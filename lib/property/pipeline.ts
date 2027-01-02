import "server-only";
import { randomUUID } from "node:crypto";
import { config } from "@/lib/config";
import { isUnavailable, markUnavailable, providerConfigured, refundCredits, reserveCredits } from "@/lib/enrich/ledger";
import { ProviderError } from "@/lib/enrich/providers/common";
import { hunterDomainSearch } from "@/lib/enrich/providers/hunter";
import { snovEmailFinder } from "@/lib/enrich/providers/snov";
import { mapLimit, scanWebsite } from "@/lib/crawler/scan";
import { splitName } from "@/lib/crawler/people";
import { googleUsage, GoogleCapError, refundGoogle, reserveGoogle, startable } from "@/lib/limits";
import { explainPlacesError } from "@/lib/places/errors";
import { PlacesApiError, searchText, type GooglePlace } from "@/lib/places/google";
import { RunError } from "@/lib/pipeline/errors";
import { getStore } from "@/lib/storage";
import { AGENT_TITLE_RE, brokerageOffice, cityFromAddress, emailDomain, HOME_SEARCH_RE, matchBrokerage, scoreAgent, siteKeyOf } from "./score";
import { getPropertyRun, getPropertySettings, listAgents, savePropertyRun, updateAgent } from "./store";
import { propertyEstimate, RESULT_LIMITS, type AgentEmail, type PropertyAgent, type PropertyRun, type ResultLimit } from "./types";

const FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.nationalPhoneNumber",
  "places.websiteUri",
  "places.googleMapsUri",
  "places.businessStatus",
].join(",");

const STEP_BUDGET_MS = 40_000;
const SCAN_BATCH = 4;
const LOCK_TTL_S = 75;

const lockKey = (id: string) => `pa:lock:${id}`;

async function withLock<T>(id: string, fn: () => Promise<T>): Promise<T> {
  const store = getStore();
  if (!(await store.acquireLock(lockKey(id), LOCK_TTL_S))) throw new RunError("This search is busy with another step — retrying shortly.", 409);
  try {
    return await fn();
  } finally {
    await store.releaseLock(lockKey(id));
  }
}

async function mustGet(id: string): Promise<PropertyRun> {
  const run = await getPropertyRun(id);
  if (!run) throw new RunError("Property search not found (Google data is kept 30 days).", 404);
  return run;
}

function log(run: PropertyRun, message: string, level: "info" | "warn" | "error" = "info") {
  run.log.unshift({ at: Date.now(), level, message });
  run.log = run.log.slice(0, 200);
}

const clean = (list: string[]) => [...new Set(list.map((x) => x.trim()).filter(Boolean))];

export interface PropertyEstimateResult {
  demo: boolean;
  queries: number;
  requests: number;
  pageSize: number;
  used: number;
  limit: number;
  startable: number;
  blocked: boolean;
  message?: string;
}

/** Google requests a search will use at most, checked against the monthly limit (95 % rule). */
export async function estimatePropertySearch(input: { cities: string[]; terms: string[]; limit: number }): Promise<PropertyEstimateResult> {
  const cities = clean(input.cities);
  const terms = clean(input.terms);
  const est = propertyEstimate(cities.length, terms.length, input.limit);
  const demo = config.demoMode;
  const g = await googleUsage();
  const can = startable(g.used, g.limit);
  const blocked = !demo && (can === 0 || est.requests > can);
  return {
    demo,
    ...est,
    used: g.used,
    limit: g.limit,
    startable: can,
    blocked,
    message: demo
      ? "No Google key — this search uses demo data and no requests."
      : can === 0
        ? `Google is at ${g.used} of ${g.limit} requests this month (95 % or more) — new searches are blocked. Raise the limit in Settings or wait for the 1st.`
        : est.requests > can
          ? `This search needs up to ${est.requests} requests but only ${can} can start this month. Pick fewer cities or terms.`
          : undefined,
  };
}

export async function createPropertyRun(input: { cities: string[]; terms: string[]; limit: number; confirmed: boolean }): Promise<PropertyRun> {
  if (!input.confirmed) throw new RunError("Confirm the Google request estimate first.", 400);
  const cities = clean(input.cities);
  const terms = clean(input.terms);
  if (!cities.length || !terms.length) throw new RunError("Pick at least one city and one search term.", 400);
  if (!(RESULT_LIMITS as readonly number[]).includes(input.limit)) throw new RunError("Result limit must be 5, 25 or 50.", 400);
  const settings = await getPropertySettings();
  const est = await estimatePropertySearch({ cities, terms, limit: input.limit });
  if (est.blocked) throw new RunError(est.message ?? "Google limit reached.", 409);

  const now = Date.now();
  const queries = terms.flatMap((term) => cities.map((city) => ({ city, term })));
  const run: PropertyRun = {
    id: randomUUID().slice(0, 8) + now.toString(36),
    createdAt: now,
    updatedAt: now,
    demo: est.demo,
    status: "running",
    stage: "search",
    params: { cities, terms, limit: input.limit as ResultLimit, state: settings.state },
    queries,
    cursor: 0,
    pageSize: est.pageSize,
    requestsPlanned: est.demo ? 0 : est.requests,
    requestsUsed: 0,
    emptyQueries: 0,
    duplicates: 0,
    agents: [],
    scanCursor: 0,
    errors: [],
    log: [],
  };
  log(
    run,
    est.demo
      ? "Demo mode (no GOOGLE_PLACES_API_KEY): sample agents, no requests used."
      : `Search created: ${queries.length} Google request${queries.length === 1 ? "" : "s"} at most (${est.pageSize} result${est.pageSize === 1 ? "" : "s"} each), stopping at ${input.limit} agents.`,
  );
  await savePropertyRun(run);
  return run;
}

// ─── Steps ──────────────────────────────────────────────────────────────────────────────

export async function stepPropertyRun(id: string): Promise<PropertyRun> {
  return withLock(id, async () => {
    const run = await mustGet(id);
    if (run.status !== "running") return run;
    const deadline = Date.now() + STEP_BUDGET_MS;
    if (run.stage === "search") await stepSearch(run, deadline);
    if (run.stage === "scan" && Date.now() < deadline - 5000) await stepScan(run);
    if (run.stage === "done") finish(run);
    await savePropertyRun(run);
    return run;
  });
}

export async function stopPropertyRun(id: string): Promise<PropertyRun> {
  return withLock(id, async () => {
    const run = await mustGet(id);
    if (run.status === "running") {
      run.status = "stopped";
      run.stage = "done";
      run.stopReason = "Stopped by you";
      log(run, `Stopped by you — ${run.agents.length} agents kept.`, "warn");
      await savePropertyRun(run);
    }
    return run;
  });
}

function finish(run: PropertyRun) {
  if (run.status === "running") run.status = run.errors.length && !run.agents.length && run.errors.some((e) => e.kind !== "other") ? "error" : "done";
  const withEmail = run.agents.filter((a) => a.emails.length).length;
  log(
    run,
    `Done: ${run.agents.length} agents (${withEmail} with email), ${run.duplicates} duplicates removed, ${run.requestsUsed} Google request${run.requestsUsed === 1 ? "" : "s"} used${run.emptyQueries ? `, ${run.emptyQueries} search${run.emptyQueries === 1 ? "" : "es"} with no results` : ""}${run.errors.length ? `, ${run.errors.length} failed` : ""}.`,
    run.errors.length ? "warn" : "info",
  );
}

interface Known {
  ids: Set<string>;
  sites: Set<string>;
  emails: Set<string>;
}

async function knownAgents(run: PropertyRun): Promise<Known> {
  const others = (await listAgents()).filter((a) => a.runId !== run.id);
  const all = [...others, ...run.agents];
  return {
    ids: new Set(all.map((a) => a.placeId)),
    sites: new Set(all.map((a) => a.siteKey).filter((x): x is string => Boolean(x))),
    emails: new Set(all.flatMap((a) => a.emails.map((e) => e.address.toLowerCase()))),
  };
}

function toAgent(p: GooglePlace, q: { city: string; term: string }, run: PropertyRun, brokerages: string[]): PropertyAgent {
  const name = p.displayName?.text?.trim() || "Unnamed";
  const brokerage = matchBrokerage(name, brokerages);
  const office = brokerageOffice(name, brokerage);
  const site = siteKeyOf(p.websiteUri);
  const a: PropertyAgent = {
    placeId: p.id,
    name,
    brokerage,
    city: cityFromAddress(p.formattedAddress, q.city),
    state: run.params.state,
    address: p.formattedAddress,
    phone: p.nationalPhoneNumber,
    website: p.websiteUri,
    siteKey: site.key,
    sharedSite: site.shared || undefined,
    mapsUrl: p.googleMapsUri,
    term: q.term,
    emails: [],
    site: { scanned: false, working: null, homeSearch: false, leadForm: false, agentsListed: 0, pages: 0 },
    review: office,
    reviewReason: office ? `${brokerage} office — review before contacting` : undefined,
    score: 0,
    scoreLines: [],
    foundAt: Date.now(),
    runId: run.id,
    demo: run.demo || undefined,
  };
  return rescore(a);
}

function rescore(a: PropertyAgent): PropertyAgent {
  const s = scoreAgent(a);
  return { ...a, score: s.score, scoreLines: s.lines };
}

async function stepSearch(run: PropertyRun, deadline: number) {
  const settings = await getPropertySettings();
  const known = await knownAgents(run);
  while (run.cursor < run.queries.length && run.agents.length < run.params.limit && Date.now() < deadline - 8000) {
    const q = run.queries[run.cursor];
    const label = `"${q.term}" in ${q.city}, ${run.params.state}`;
    let places: GooglePlace[] = [];
    if (run.demo) {
      places = demoPlaces(q, run.cursor, run.pageSize);
    } else {
      let reserved = false;
      try {
        const res = await searchText({
          keyword: `${q.term} in ${q.city}, ${run.params.state}`,
          regionCode: "US",
          pageSize: run.pageSize,
          fieldMask: FIELD_MASK,
          maxRetries: 1,
          beforeRequest: async () => {
            await reserveGoogle("property", "search");
            reserved = true;
            run.requestsUsed++;
          },
          afterFailure: async () => {
            if (reserved) {
              reserved = false;
              run.requestsUsed = Math.max(0, run.requestsUsed - 1);
              await refundGoogle("property", "search");
            }
          },
        });
        places = res.places;
      } catch (err) {
        run.cursor++;
        if (err instanceof GoogleCapError) {
          const info = { kind: "limit", message: err.message };
          run.errors.push({ query: label, ...info, at: Date.now() });
          stopSearch(run, err.message);
          return;
        }
        const e = err instanceof PlacesApiError ? err : new PlacesApiError((err as Error).message, 0, true, "network");
        const info = explainPlacesError(e);
        run.errors.push({ query: label, kind: info.kind, message: info.title, fix: info.fix, at: Date.now() });
        log(run, `${label}: ${info.title}. ${info.fix}`, "error");
        console.error(`[property] run=${run.id} query=${label} kind=${info.kind} status=${e.status}`);
        if (e.stops) {
          stopSearch(run, `${info.title}. ${info.fix}`);
          return;
        }
        continue;
      }
    }
    run.cursor++;
    const open = places.filter((p) => !p.businessStatus || p.businessStatus === "OPERATIONAL");
    if (!open.length) {
      run.emptyQueries++;
      log(run, `${label}: Google returned no results (the request worked).`, "warn");
      continue;
    }
    let added = 0;
    let dupes = 0;
    for (const p of open) {
      if (run.agents.length >= run.params.limit) break;
      const a = toAgent(p, q, run, settings.brokerages);
      if (known.ids.has(a.placeId) || (a.siteKey && known.sites.has(a.siteKey))) {
        dupes++;
        continue;
      }
      known.ids.add(a.placeId);
      if (a.siteKey) known.sites.add(a.siteKey);
      run.agents.push(a);
      added++;
    }
    run.duplicates += dupes;
    log(run, `${label}: ${open.length} result${open.length === 1 ? "" : "s"} → ${added} new, ${dupes} duplicate${dupes === 1 ? "" : "s"}.`);
  }
  if (run.cursor >= run.queries.length || run.agents.length >= run.params.limit) {
    if (run.agents.length >= run.params.limit) log(run, `Reached your limit of ${run.params.limit} agents — remaining searches skipped (no requests used for them).`);
    run.stage = run.agents.length ? "scan" : "done";
  }
}

function stopSearch(run: PropertyRun, reason: string) {
  run.stopReason = reason;
  log(run, `Search stopped: ${reason}`, "error");
  run.stage = run.agents.length ? "scan" : "done";
  if (!run.agents.length) run.status = "error";
}

const SITE_EMAIL_LIMIT = 5;
const GENERIC_LOCAL_RE = /^(?:info|hello|contact|office|admin|support|help|team|sales|marketing|press|media|careers|jobs|hr|privacy|legal|compliance|webmaster|noreply)\b/;

async function stepScan(run: PropertyRun) {
  const batch = run.agents.slice(run.scanCursor, run.scanCursor + SCAN_BATCH);
  if (!batch.length) {
    await dedupeEmails(run);
    run.stage = "done";
    return;
  }
  const updated = await mapLimit(batch, SCAN_BATCH, (a) => scanAgent(a, run.demo));
  updated.forEach((a, i) => (run.agents[run.scanCursor + i] = a));
  run.scanCursor += batch.length;
  log(run, `Checked ${Math.min(run.scanCursor, run.agents.length)} of ${run.agents.length} websites.`);
  if (run.scanCursor >= run.agents.length) {
    await dedupeEmails(run);
    run.stage = "done";
  }
}

/** Drop agents whose email already belongs to another saved agent (dedupe by email). */
async function dedupeEmails(run: PropertyRun) {
  const known = await knownAgents({ ...run, agents: [] });
  const keep: PropertyAgent[] = [];
  let removed = 0;
  for (const a of run.agents) {
    const dup = a.emails.find((e) => known.emails.has(e.address.toLowerCase()));
    if (dup) {
      removed++;
      log(run, `${a.name}: removed — ${dup.address} already belongs to another saved agent.`, "warn");
      continue;
    }
    for (const e of a.emails) known.emails.add(e.address.toLowerCase());
    keep.push(a);
  }
  run.agents = keep;
  run.duplicates += removed;
}

/** Scan the agent's own website: published emails, agent name, home search / lead form. Never guesses. */
export async function scanAgent(a: PropertyAgent, demo = false): Promise<PropertyAgent> {
  if (!a.website) return rescore({ ...a, site: { ...a.site, scanned: true, working: null, note: "No website on Google" } });
  if (demo) return rescore(demoScan(a));
  let homeSearch = false;
  try {
    const r = await scanWebsite(a.website, {
      titleRe: AGENT_TITLE_RE,
      inspect: (html) => {
        homeSearch ||= HOME_SEARCH_RE.test(html);
      },
    });
    const working = r.state === "done" ? true : r.site.httpStatus && r.site.httpStatus >= 400 ? false : r.state === "blocked" ? null : false;
    const siteDomain = siteKeyOf(a.website).domain;
    // On a shared brokerage page (kw.com/jane…) the brokerage's own inboxes (info@kw.com) are not the agent's.
    const emails: AgentEmail[] = r.emails
      .filter((e) => !/no-?reply|donotreply|example\.|sentry|wixpress/i.test(e.address))
      .filter((e) => !(a.sharedSite && siteDomain && emailDomain(e.address) === siteDomain && GENERIC_LOCAL_RE.test(e.address.split("@")[0])))
      .slice(0, SITE_EMAIL_LIMIT)
      .map((e) => ({ address: e.address.toLowerCase(), source: "Website" as const, detail: siteDomain, at: Date.now() }));
    const agents = r.people.filter((p) => AGENT_TITLE_RE.test(p.title));
    // Only when the site names exactly one agent — a team page never picks one person for you.
    const agentName = agents.length === 1 ? agents[0].name : undefined;
    return rescore({
      ...a,
      agentName: a.agentName ?? agentName,
      emails: mergeEmails(a.emails, emails),
      site: {
        scanned: true,
        working,
        homeSearch,
        leadForm: Boolean(r.site.contactForm),
        agentsListed: agents.length,
        pages: r.site.pagesChecked.length,
        note: r.note,
      },
    });
  } catch (err) {
    return rescore({ ...a, site: { ...a.site, scanned: true, working: false, note: `Scan failed: ${(err as Error).message}` } });
  }
}

function mergeEmails(a: AgentEmail[], b: AgentEmail[]): AgentEmail[] {
  const seen = new Set(a.map((e) => e.address));
  return [...a, ...b.filter((e) => !seen.has(e.address) && seen.add(e.address))];
}

// ─── Find email (Hunter → Snov.io, only on request) ──────────────────────────────────────

export interface FindEmailPlan {
  possible: boolean;
  reason?: string;
  domain?: string;
  agentName?: string;
  hunter: { configured: boolean; used: number; limit: number; left: number; cost: string; unavailable?: string };
  snov: { configured: boolean; used: number; limit: number; left: number; cost: string; unavailable?: string; willRun: boolean };
}

async function findTarget(placeId: string): Promise<PropertyAgent> {
  const a = (await listAgents()).find((x) => x.placeId === placeId);
  if (!a) throw new RunError("Agent not found (Google data is kept 30 days).", 404);
  return a;
}

export async function findEmailPlan(placeId: string): Promise<FindEmailPlan> {
  const a = await findTarget(placeId);
  const { providerState } = await import("@/lib/enrich/ledger");
  const [h, s] = await Promise.all([providerState("hunter"), providerState("snov")]);
  const site = siteKeyOf(a.website);
  const reason = a.emails.length
    ? "The website already publishes an email — Hunter and Snov.io are only used when it has none."
    : !a.website
      ? "No website — Hunter and Snov.io need the agent's own domain."
      : site.shared
        ? `The website is a shared ${site.domain} page — searching that domain would return other agents' emails.`
        : !a.site.scanned
          ? "Check the website first."
          : undefined;
  return {
    possible: !reason,
    reason,
    domain: site.shared ? undefined : site.domain,
    agentName: a.agentName,
    hunter: { configured: h.configured, used: h.used, limit: h.limit, left: h.left, cost: "1 Hunter search", unavailable: h.unavailable?.reason },
    snov: {
      configured: s.configured,
      used: s.used,
      limit: s.limit,
      left: s.left,
      cost: "1 Snov.io credit (only if Hunter finds nothing)",
      unavailable: s.unavailable?.reason,
      willRun: Boolean(a.agentName),
    },
  };
}

export async function findEmail(placeId: string, confirmed: boolean): Promise<{ agent: PropertyAgent; message: string; creditsUsed: { hunter: number; snov: number } }> {
  if (!confirmed) throw new RunError("Confirm the credit cost first.", 400);
  const plan = await findEmailPlan(placeId);
  if (!plan.possible || !plan.domain) throw new RunError(plan.reason ?? "Not possible for this agent.", 400);
  const a = await findTarget(placeId);
  const domain = plan.domain;
  const used = { hunter: 0, snov: 0 };
  const tried: NonNullable<PropertyAgent["providerTried"]> = { ...(a.providerTried ?? {}) };
  let found: AgentEmail[] = [];

  if (providerConfigured("hunter") && !(await isUnavailable("hunter"))) {
    if (await reserveCredits("hunter", 1)) {
      try {
        const r = await hunterDomainSearch(domain, "", "");
        used.hunter = 1;
        // Only emails Hunter found published on this domain (never its pattern guesses).
        found = r.people
          .filter((p) => emailDomain(p.email) === domain && !/invalid/i.test(p.status ?? ""))
          .slice(0, 3)
          .map((p) => ({ address: p.email, source: "Hunter" as const, detail: p.status ?? undefined, at: Date.now() }));
        tried.hunter = found.length ? `${found.length} found` : "nothing found";
      } catch (e) {
        await refundCredits("hunter", 1);
        if (e instanceof ProviderError && e.fatal) await markUnavailable("hunter", e.message);
        tried.hunter = `failed: ${(e as Error).message.slice(0, 120)}`;
      }
    } else tried.hunter = "monthly limit reached";
  } else tried.hunter = providerConfigured("hunter") ? "unavailable this month" : "not connected";

  if (!found.length && a.agentName && providerConfigured("snov") && !(await isUnavailable("snov"))) {
    const n = splitName(a.agentName);
    if (n?.last && (await reserveCredits("snov", 1))) {
      try {
        const r = await snovEmailFinder(domain, { first: n.first, last: n.last });
        used.snov = 1;
        if (r && r !== "pending" && /^valid|verified/i.test(r.status ?? "") && emailDomain(r.email) === domain) {
          found = [{ address: r.email, source: "Snov.io", detail: r.status, at: Date.now() }];
          tried.snov = "verified email found";
        } else tried.snov = r === "pending" ? "still processing — try again later" : "no verified email";
      } catch (e) {
        await refundCredits("snov", 1);
        if (e instanceof ProviderError && e.fatal) await markUnavailable("snov", e.message);
        tried.snov = `failed: ${(e as Error).message.slice(0, 120)}`;
      }
    } else tried.snov = n?.last ? "monthly limit reached" : "needs a first and last name";
  } else if (!found.length) tried.snov = !a.agentName ? "skipped — no agent name on the website" : providerConfigured("snov") ? "unavailable this month" : "not connected";

  const next = await updateAgent(a.runId, placeId, (x) => rescore({ ...x, emails: mergeEmails(x.emails, found), providerTried: tried }));
  if (!next) throw new RunError("Agent not found.", 404);
  return {
    agent: next,
    creditsUsed: used,
    message: found.length ? `Found ${found.map((e) => `${e.address} (${e.source})`).join(", ")}.` : `No email found. Hunter: ${tried.hunter}. Snov.io: ${tried.snov ?? "not tried"}.`,
  };
}

/** Re-check one agent's website (no Google request). */
export async function rescanAgent(placeId: string): Promise<PropertyAgent> {
  const a = await findTarget(placeId);
  const scanned = await scanAgent({ ...a, emails: a.emails.filter((e) => e.source !== "Website") }, Boolean(a.demo));
  const next = await updateAgent(a.runId, placeId, () => scanned);
  if (!next) throw new RunError("Agent not found.", 404);
  return next;
}

// ─── Demo data (no Google key) ───────────────────────────────────────────────────────────

const DEMO_NAMES = ["Saguaro Home Advisors (demo)", "Desert Bloom Realty (demo)", "Camelback Key Team (demo)", "Sonoran Nest Realtor (demo)", "Keller Williams Realty Demo Office", "Mesa Hearth Homes (demo)"];

function demoPlaces(q: { city: string; term: string }, qi: number, pageSize: number): GooglePlace[] {
  return DEMO_NAMES.slice(0, Math.min(pageSize, 3)).map((n, i) => {
    const k = (qi * 3 + i) % DEMO_NAMES.length;
    const slug = DEMO_NAMES[k].toLowerCase().replace(/\(demo\)/, "").replace(/[^a-z]+/g, "");
    return {
      id: `demo-${slug}-${q.city.toLowerCase()}`,
      displayName: { text: DEMO_NAMES[k].replace("Demo Office", `${q.city} (demo)`) },
      formattedAddress: `${100 + k} Demo St, ${q.city}, AZ 85000, USA`,
      nationalPhoneNumber: k % 3 === 2 ? undefined : `(480) 555-01${String(10 + k)}`,
      websiteUri: k === 3 ? undefined : `https://www.${slug}-${q.city.toLowerCase().replace(/[^a-z]+/g, "")}.example/`,
      googleMapsUri: undefined,
      businessStatus: "OPERATIONAL",
    };
  });
}

function demoScan(a: PropertyAgent): PropertyAgent {
  const d = siteKeyOf(a.website).domain ?? "demo.example";
  const hasEmail = !/key/i.test(a.name);
  return {
    ...a,
    emails: hasEmail ? [{ address: `hello@${d}`, source: "Website", detail: d, at: Date.now() }] : [],
    site: { scanned: true, working: true, homeSearch: /nest|bloom/i.test(a.name), leadForm: true, agentsListed: /team/i.test(a.name) ? 4 : 1, pages: 4, note: "demo" },
  };
}

