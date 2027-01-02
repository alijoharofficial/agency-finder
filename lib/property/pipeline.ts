import "server-only";
import { randomUUID } from "node:crypto";
import { config } from "@/lib/config";
import { baseDomain, hostOf } from "@/lib/crawler/extract";
import { checkMx } from "@/lib/crawler/mx";
import { mapLimit, scanWebsite } from "@/lib/crawler/scan";
import { dncMatch, loadDncIndex, type DncIndex } from "@/lib/dnc";
import { azDate } from "@/lib/exports-log";
import { googleUsage, GoogleCapError, refundGoogle, reserveGoogle, startable } from "@/lib/limits";
import { explainPlacesError } from "@/lib/places/errors";
import { PlacesApiError, searchText, type GooglePlace } from "@/lib/places/google";
import { RunError } from "@/lib/pipeline/errors";
import { getStore } from "@/lib/storage";
import { chooseEmail, type FoundEmail, type MxLookup } from "./email-check";
import { AGENT_TITLE_RE, brokerageFromDomain, brokerageOffice, HOME_SEARCH_RE, matchBrokerage, scoreSaved, siteKeyOf } from "./score";
import { areaSteps, initialQueue, nextPage, requestBudget, stepLabel, type RequestBudget } from "./search-plan";
import { backfillSeen, getSeen, indexShown, lookupShown, markSeen, nameKey, type SeenRecord } from "./seen";
import { pageEmails, REALTOR_PATHS, siteName, sitePhone } from "./site";
import { getPropertyRun, getPropertySettings, getSavedAgents, savePropertyRun, saveAgent } from "./store";
import {
  EMAIL_CHECK_LABEL,
  EMPTY_COUNTERS,
  RESULT_LIMITS,
  WEBSITE_ERROR_TRIES,
  type Candidate,
  type PropertyRun,
  type ResultLimit,
  type SavedAgent,
  type SearchStep,
} from "./types";

// Google returns only the Place ID, website, status and location — nothing else is asked for or
// stored. Everything shown (name, phone, email) is read from the agent's own website.
const FIELD_MASK = ["places.id", "places.websiteUri", "places.businessStatus", "places.location", "nextPageToken"].join(",");

const STEP_BUDGET_MS = 45_000;
/** Start a website batch only with this much time left (a site may take up to ~28 s). */
const SCAN_NEEDS_MS = 31_000;
const SEARCH_NEEDS_MS = 12_000;
const SCAN_BATCH = 4;
const LOCK_TTL_S = 80;

const lockKey = (id: string) => `pa:lock:${id}`;
const dayKey = () => `pa:google:day:${azDate()}`;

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
  if (!run) throw new RunError("Property search not found (searches are kept 30 days).", 404);
  return run;
}

function log(run: PropertyRun, message: string, level: "info" | "warn" | "error" = "info") {
  run.log.unshift({ at: Date.now(), level, message });
  run.log = run.log.slice(0, 300);
}

const clean = (list: string[]) => [...new Set(list.map((x) => x.trim()).filter(Boolean))];

// ─── Estimate and create ────────────────────────────────────────────────────────────────

export interface PropertyEstimateResult {
  demo: boolean;
  budget: RequestBudget;
  monthUsed: number;
  monthLimit: number;
  blocked: boolean;
  message?: string;
}

async function dailyUsed(): Promise<number> {
  return Number((await getStore().getJson<number>(dayKey())) ?? 0);
}

/** The most Google requests a search may use: your choice, capped by the per-search, daily and monthly limits. */
export async function estimatePropertySearch(input: { maxRequests?: number }): Promise<PropertyEstimateResult> {
  const settings = await getPropertySettings();
  const demo = config.demoMode;
  const [g, today] = await Promise.all([googleUsage(), dailyUsed()]);
  const budget = requestBudget({
    asked: input.maxRequests,
    perRun: settings.maxRequestsPerRun,
    dailyLimit: settings.dailyRequestLimit,
    dailyUsed: today,
    monthlyStartable: startable(g.used, g.limit),
  });
  const blocked = !demo && budget.max === 0;
  return {
    demo,
    budget,
    monthUsed: g.used,
    monthLimit: g.limit,
    blocked,
    message: demo
      ? "No Google key — this search uses demo data and no requests."
      : !blocked
        ? undefined
        : budget.limitedBy === "daily limit"
          ? `Today's limit for this tool is used (${today} of ${settings.dailyRequestLimit} Google requests). It resets at midnight Arizona time — or raise it in Settings.`
          : budget.limitedBy === "monthly limit"
            ? `Google is at ${g.used} of ${g.limit} requests this month (95 % or more) — new searches are blocked. Raise the limit in Settings or wait for the 1st.`
            : "The per-search request limit in Settings is 0 — raise it to search.",
  };
}

export async function createPropertyRun(input: { cities: string[]; terms: string[]; limit: number; maxRequests?: number; confirmed: boolean }): Promise<PropertyRun> {
  if (!input.confirmed) throw new RunError("Confirm the Google request estimate first.", 400);
  const cities = clean(input.cities);
  const terms = clean(input.terms);
  if (!cities.length || !terms.length) throw new RunError("Pick at least one city and one search term.", 400);
  if (!(RESULT_LIMITS as readonly number[]).includes(input.limit)) throw new RunError("Agents with email must be 5, 25 or 50.", 400);
  const settings = await getPropertySettings();
  const est = await estimatePropertySearch({ maxRequests: input.maxRequests });
  if (est.blocked) throw new RunError(est.message ?? "Google limit reached.", 409);

  const backfilled = await backfillSeen();
  const now = Date.now();
  const run: PropertyRun = {
    id: randomUUID().slice(0, 8) + now.toString(36),
    version: 2,
    createdAt: now,
    updatedAt: now,
    demo: est.demo,
    status: "running",
    stage: "work",
    params: { cities, terms, limit: input.limit as ResultLimit, state: settings.state, maxRequests: est.demo ? 0 : est.budget.max },
    queue: initialQueue(cities, terms),
    cityPoints: {},
    areasPlanned: [],
    candidates: [],
    candCursor: 0,
    counters: { ...EMPTY_COUNTERS },
    requestsUsed: 0,
    newIds: [],
    errors: [],
    log: [],
  };
  if (backfilled) log(run, `Added ${backfilled} agents saved earlier to the seen list (once).`);
  log(
    run,
    est.demo
      ? "Demo mode (no GOOGLE_PLACES_API_KEY): sample agents, no requests used."
      : `Search created: up to ${est.budget.max} Google request${est.budget.max === 1 ? "" : "s"} (${est.budget.limitedBy}), stopping at ${input.limit} new agents with email.`,
  );
  await savePropertyRun(run);
  return run;
}

// ─── Steps ──────────────────────────────────────────────────────────────────────────────

/** Dependencies a test can replace (mock Google, websites and DNS). */
export const propertyDeps = {
  searchText,
  scanWebsite,
  mx: ((domain: string) => checkMx(domain)) as MxLookup,
};

/** One step: website batches first (so found agents are saved quickly), then the next Google search. */
export async function stepPropertyRun(id: string): Promise<PropertyRun> {
  return withLock(id, async () => {
    const run = await mustGet(id);
    if (run.version !== 2 || run.status !== "running") return run;
    const started = Date.now();
    const left = () => STEP_BUDGET_MS - (Date.now() - started);
    const dnc = await loadDncIndex();
    while (run.status === "running") {
      if (run.counters.newWithEmail >= run.params.limit) {
        finish(run, "limit");
        break;
      }
      if (run.candCursor < run.candidates.length) {
        if (left() < SCAN_NEEDS_MS) break;
        await scanBatch(run, dnc);
        await savePropertyRun(run);
        continue;
      }
      if (!run.demo && run.requestsUsed >= run.params.maxRequests) {
        finish(run, "requests");
        break;
      }
      const step = nextStep(run);
      if (!step) {
        finish(run, "empty");
        break;
      }
      if (left() < SEARCH_NEEDS_MS) {
        run.queue.unshift(step);
        break;
      }
      await searchStep(run, step, dnc);
      await savePropertyRun(run);
    }
    await addSuggestion(run);
    await savePropertyRun(run);
    return run;
  });
}

async function addSuggestion(run: PropertyRun) {
  if (run.stage !== "done" || !run.suggestion || run.suggestion.includes("Try ")) return;
  const city = await suggestCity(run);
  run.suggestion += city ? ` Try ${city}.` : " Try another search term, or add cities in Settings.";
}

export async function stopPropertyRun(id: string): Promise<PropertyRun> {
  return withLock(id, async () => {
    const run = await mustGet(id);
    if (run.status === "running") {
      finish(run, "stopped");
      await addSuggestion(run);
      await savePropertyRun(run);
    }
    return run;
  });
}

/** Next search. A city's marker step adds its smaller areas once its plain searches are done. */
function nextStep(run: PropertyRun): SearchStep | undefined {
  for (;;) {
    const step = run.queue.shift();
    if (!step?.planAreas) return step;
    if (run.areasPlanned.includes(step.city)) continue;
    run.areasPlanned.push(step.city);
    const areas = areaSteps(step.city, run.params.terms, run.cityPoints[step.city] ?? []);
    if (areas.length) {
      run.queue.unshift(...areas);
      log(run, `${step.city}: no more pages — trying ${areas.length / run.params.terms.length} smaller areas for new agents.`);
    }
  }
}

async function reserveRequest(run: PropertyRun): Promise<void> {
  const settings = await getPropertySettings();
  const store = getStore();
  const day = await store.incrKey(dayKey(), 1, 3 * 86400);
  if (day > settings.dailyRequestLimit) {
    await store.incrKey(dayKey(), -1, 3 * 86400);
    throw new DailyCapError(settings.dailyRequestLimit);
  }
  try {
    await reserveGoogle("property", "search");
  } catch (e) {
    await store.incrKey(dayKey(), -1, 3 * 86400);
    throw e;
  }
  run.requestsUsed++;
}

async function refundRequest(run: PropertyRun): Promise<void> {
  run.requestsUsed = Math.max(0, run.requestsUsed - 1);
  await Promise.all([getStore().incrKey(dayKey(), -1, 3 * 86400), refundGoogle("property", "search")]);
}

class DailyCapError extends Error {
  constructor(public limit: number) {
    super(`Today's limit of ${limit} Google requests for Property Agent Finder is reached. It resets at midnight Arizona time — or raise it in Settings.`);
  }
}

async function searchStep(run: PropertyRun, step: SearchStep, dnc: DncIndex) {
  const label = stepLabel(step, run.params.state);
  let places: GooglePlace[] = [];
  let token: string | undefined;
  if (run.demo) {
    ({ places, token } = demoSearch(step));
  } else {
    let reserved = false;
    try {
      const res = await propertyDeps.searchText({
        keyword: `${step.term} in ${step.city}, ${run.params.state}`,
        regionCode: "US",
        pageSize: 20,
        pageToken: step.pageToken,
        cell: step.area ? { lat: step.area.lat, lng: step.area.lng, radiusM: step.area.radiusM } : undefined,
        fieldMask: FIELD_MASK,
        maxRetries: 1,
        beforeRequest: async () => {
          await reserveRequest(run);
          reserved = true;
        },
        afterFailure: async () => {
          if (reserved) {
            reserved = false;
            await refundRequest(run);
          }
        },
      });
      places = res.places;
      token = res.nextPageToken;
    } catch (err) {
      if (err instanceof GoogleCapError || err instanceof DailyCapError) {
        run.errors.push({ query: label, kind: "limit", message: err.message, fix: "Raise the limit in Settings, or try again later.", at: Date.now() });
        finish(run, "cap", err.message);
        return;
      }
      const e = err instanceof PlacesApiError ? err : new PlacesApiError((err as Error).message, 0, true, "network");
      const info = explainPlacesError(e);
      run.errors.push({ query: label, kind: info.kind, message: info.title, fix: info.fix, at: Date.now() });
      log(run, `${label}: ${info.title}. ${info.fix}`, "error");
      console.error(`[property] run=${run.id} kind=${info.kind} status=${e.status}`);
      if (e.stops) finish(run, "error", `${info.title}. ${info.fix}`);
      return;
    }
  }

  const more = nextPage(step, token);
  if (more) run.queue.unshift(more);

  const open = places.filter((p) => p.id && (!p.businessStatus || p.businessStatus === "OPERATIONAL"));
  const pts = (run.cityPoints[step.city] ??= []);
  for (const p of open) if (p.location && pts.length < 120) pts.push({ lat: p.location.latitude, lng: p.location.longitude });
  run.counters.checked += open.length;
  if (!open.length) {
    log(run, `${label}: Google returned no results (the request worked).`, "warn");
    return;
  }

  const seen = await getSeen(open.map((p) => p.id));
  const inRun = new Set(run.candidates.map((c) => c.placeId));
  const noSite: Record<string, SeenRecord> = {};
  let queued = 0;
  let already = 0;
  let noWebsite = 0;
  let blocked = 0;
  for (const p of open) {
    if (inRun.has(p.id)) {
      already++;
      continue;
    }
    const s = seen[p.id];
    if (s && s.run === run.id && s.r !== "website_error") {
      // This run already handled it in a step whose own save was lost: count it once, no duplicate.
      inRun.add(p.id);
      await recoverOwn(run, p.id, s);
      continue;
    }
    if (s && !(s.r === "website_error" && s.n < WEBSITE_ERROR_TRIES)) {
      already++;
      continue;
    }
    if (!p.websiteUri) {
      noWebsite++;
      noSite[p.id] = { r: "no_email", at: Date.now(), n: 0, why: "no website on Google", run: run.id };
      continue;
    }
    if (dncMatch(dnc, { websites: [siteKeyOf(p.websiteUri).shared ? undefined : p.websiteUri] })) {
      blocked++;
      continue;
    }
    inRun.add(p.id);
    run.candidates.push({ placeId: p.id, website: p.websiteUri, city: step.city, term: step.term, tries: s?.n ?? 0 });
    queued++;
  }
  await markSeen(noSite);
  run.counters.alreadySeen += already;
  run.counters.noWebsite += noWebsite;
  run.counters.doNotContact += blocked;
  log(
    run,
    `${label}: ${open.length} result${open.length === 1 ? "" : "s"} → ${queued} new to check, ${already} already seen${noWebsite ? `, ${noWebsite} without a website` : ""}${blocked ? `, ${blocked} on Do Not Contact` : ""}.`,
  );
}

type ScanOutcome = { kind: "email"; agent: SavedAgent } | { kind: "no_email"; why: string } | { kind: "error"; why: string };

async function scanBatch(run: PropertyRun, dnc: DncIndex) {
  const batch = run.candidates.slice(run.candCursor, run.candCursor + SCAN_BATCH);
  // Someone else (another tab or device) may have checked these since they were queued.
  const seen = await getSeen(batch.map((c) => c.placeId));
  const todo: Candidate[] = [];
  for (const c of batch) {
    const s = seen[c.placeId];
    if (!s || (s.r === "website_error" && s.n <= c.tries)) {
      todo.push(c);
      continue;
    }
    if (s.run === run.id) await recoverOwn(run, c.placeId, s);
    else run.counters.alreadySeen++;
  }
  const outcomes = await mapLimit(todo, SCAN_BATCH, (c) => (run.demo ? demoScan(c, run) : scanCandidate(c, run)));
  let i = 0;
  for (; i < todo.length; i++) {
    if (run.counters.newWithEmail >= run.params.limit) break;
    await record(run, todo[i], outcomes[i], dnc);
  }
  // Candidates not processed because the limit was reached stay unseen for later searches.
  run.candCursor += batch.length - (todo.length - i);
  log(run, `Checked websites: ${run.counters.newWithEmail} new with email so far.`);
}

/** A step saved this candidate but stopped before the run itself was saved: count it once, no duplicate. */
async function recoverOwn(run: PropertyRun, placeId: string, s: SeenRecord) {
  if (s.r === "shown") {
    if (!run.newIds.includes(placeId) && (await getSavedAgents([placeId])).length) {
      run.newIds.push(placeId);
      run.counters.newWithEmail++;
    }
  } else if (s.r === "no_email") run.counters.noEmail++;
  else if (s.r === "website_error") run.counters.websiteErrors++;
  else run.counters.duplicates++;
}

async function record(run: PropertyRun, c: Candidate, o: ScanOutcome, dnc: DncIndex) {
  const at = Date.now();
  if (o.kind === "error") {
    const n = c.tries + 1;
    run.counters.websiteErrors++;
    await markSeen({ [c.placeId]: { r: "website_error", at, n, why: o.why, run: run.id } });
    log(run, `${c.website}: ${o.why}${n < WEBSITE_ERROR_TRIES ? " — will retry in a later search" : " — no more retries"}.`, "warn");
    return;
  }
  if (o.kind === "no_email") {
    run.counters.noEmail++;
    await markSeen({ [c.placeId]: { r: "no_email", at, n: c.tries + 1, why: o.why, run: run.id } });
    return;
  }
  const a = o.agent;
  if (dncMatch(dnc, { emails: [a.email], websites: [a.website] })) {
    run.counters.doNotContact++;
    log(run, `${a.website}: on Do Not Contact — not shown.`, "warn");
    return;
  }
  const key = nameKey(a.siteKey, a.agentName);
  const hit = await lookupShown([a.email], [key]);
  const dupOf = hit.email[a.email.toLowerCase()] ?? hit.name[key];
  if (dupOf && dupOf !== a.placeId) {
    run.counters.duplicates++;
    await markSeen({ [c.placeId]: { r: "duplicate", at, n: c.tries + 1, why: hit.email[a.email.toLowerCase()] ? `same email as ${dupOf}` : `same website and name as ${dupOf}`, run: run.id } });
    return;
  }
  // Save first; mark "shown" only once the record is stored.
  await saveAgent(a);
  await markSeen({ [c.placeId]: { r: "shown", at, n: c.tries + 1, run: run.id } });
  await indexShown(a.placeId, a.email, key);
  if (!run.newIds.includes(a.placeId)) run.newIds.push(a.placeId);
  run.counters.newWithEmail++;
}

/** Open the agent's own website and keep the best checked email, with name and phone from the site. */
async function scanCandidate(c: Candidate, run: PropertyRun): Promise<ScanOutcome> {
  const found: FoundEmail[] = [];
  let home: string | undefined;
  let phone: string | undefined;
  let name: string | undefined;
  let homeSearch = false;
  try {
    const r = await propertyDeps.scanWebsite(c.website, {
      titleRe: AGENT_TITLE_RE,
      extraPaths: REALTOR_PATHS,
      inspect: (html, url) => {
        if (home === undefined) home = html;
        homeSearch ||= HOME_SEARCH_RE.test(html);
        phone ??= sitePhone(html);
        name ??= siteName(html);
        found.push(...pageEmails(html, url));
      },
    });
    if (r.state === "failed") return { kind: "error", why: r.note ?? "website did not load" };
    if (r.state === "blocked") return { kind: "no_email", why: r.note ?? "robots.txt disallows scanning" };
    const finalUrl = r.site.finalUrl ?? c.website;
    const site = siteKeyOf(finalUrl);
    const siteDomain = baseDomain(hostOf(finalUrl) ?? "");
    const agents = r.people.filter((p) => AGENT_TITLE_RE.test(p.title));
    const agentName = agents.length === 1 ? agents[0].name : undefined;
    // On a shared brokerage page (kw.com/jane) the brokerage's general inboxes are not the agent's.
    const usable = site.shared ? found.filter((f) => !(f.address.endsWith(`@${siteDomain}`) && /^(info|contact|office|hello|admin)@/.test(f.address))) : found;
    const choice = await chooseEmail(usable, { siteDomain, agentName, siteName: name }, propertyDeps.mx);
    if (!choice.chosen) {
      const why = choice.rejected.length ? `no usable email (${choice.rejected.slice(0, 2).map((x) => `${x.address}: ${x.reason}`).join("; ")})` : r.site.contactForm ? "contact form only" : "no email on the website";
      return { kind: "no_email", why };
    }
    const settings = await getPropertySettings();
    const title = home?.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
    const brokerage = matchBrokerage(`${name ?? ""} ${title}`, settings.brokerages) ?? brokerageFromDomain(choice.chosen.address.split("@")[1]) ?? brokerageFromDomain(siteDomain);
    const office = brokerageOffice(name ?? title, brokerage) && !agentName;
    const base = {
      placeId: c.placeId,
      agentName,
      siteName: name,
      brokerage,
      city: c.city,
      state: run.params.state,
      term: c.term,
      email: choice.chosen.address,
      emailType: choice.chosen.type,
      emailPage: choice.chosen.page,
      emailCheck: EMAIL_CHECK_LABEL,
      phone,
      website: finalUrl,
      siteKey: site.key ?? siteDomain,
      homeSearch,
      leadForm: Boolean(r.site.contactForm),
      agentsListed: agents.length,
      pages: r.site.pagesChecked.length,
      review: office,
      reviewReason: office ? `${brokerage} office — review before contacting` : undefined,
      foundAt: Date.now(),
      runId: run.id,
    } satisfies Omit<SavedAgent, "score" | "scoreLines">;
    const s = scoreSaved(base);
    return { kind: "email", agent: { ...base, score: s.score, scoreLines: s.lines } };
  } catch (err) {
    return { kind: "error", why: `scan failed: ${(err as Error).message}` };
  }
}

function finish(run: PropertyRun, reason: "limit" | "requests" | "empty" | "stopped" | "cap" | "error", detail?: string) {
  run.stage = "done";
  const c = run.counters;
  const found = c.newWithEmail;
  const wanted = run.params.limit;
  const why: Record<typeof reason, string> = {
    limit: `Reached ${wanted} new agents with email.`,
    requests: `Used the ${run.params.maxRequests} Google request${run.params.maxRequests === 1 ? "" : "s"} allowed for this search.`,
    empty: "No new agents left for these cities and terms.",
    stopped: "Stopped by you.",
    cap: detail ?? "A Google limit was reached.",
    error: detail ?? "Google returned an error.",
  };
  run.stopReason = why[reason];
  run.status = reason === "stopped" ? "stopped" : reason === "error" && !found ? "error" : "done";
  run.summary = [
    `${c.checked} checked`,
    `${found} new with email`,
    `${c.noEmail + c.noWebsite} no email`,
    `${c.alreadySeen} already seen`,
    `${c.websiteErrors} website error${c.websiteErrors === 1 ? "" : "s"}`,
    ...(c.duplicates ? [`${c.duplicates} duplicate${c.duplicates === 1 ? "" : "s"}`] : []),
    ...(c.doNotContact ? [`${c.doNotContact} Do Not Contact`] : []),
    `${run.requestsUsed} Google request${run.requestsUsed === 1 ? "" : "s"}`,
  ].join(" | ");
  if (found < wanted && reason !== "error") {
    const where = run.params.cities.join(", ");
    run.suggestion = found ? `Only ${found} new agent${found === 1 ? "" : "s"} with email found in ${where}.` : `No new agents with email found in ${where}.`;
  }
  log(run, `${run.stopReason} ${run.summary}`, run.errors.length ? "warn" : "info");
}

/** Cities from Settings not in this search — the summary suggests the first one. */
export async function suggestCity(run: PropertyRun): Promise<string | undefined> {
  const s = await getPropertySettings();
  return s.cities.find((c) => !run.params.cities.includes(c));
}

// ─── Demo (no Google key) ───────────────────────────────────────────────────────────────

const DEMO = [
  { slug: "saguaro-home-advisors", email: "maria@saguarohomeadvisors.example" },
  { slug: "desert-bloom-realty", email: null },
  { slug: "camelback-key-team", email: "team@camelbackkeyteam.example" },
  { slug: "sonoran-nest-realtor", email: "info@sonorannest.example" },
  { slug: "no-website", email: null, noSite: true },
  { slug: "mesa-hearth-homes", email: "dan@mesahearthhomes.example" },
  { slug: "broken-site-realty", email: null, error: true },
];

function demoSearch(step: SearchStep): { places: GooglePlace[]; token?: string } {
  if (step.area || step.page > 1) return { places: [] };
  const city = step.city.toLowerCase().replace(/[^a-z]+/g, "-");
  const places = DEMO.map((d) => ({
    id: `demo-${d.slug}-${city}`,
    websiteUri: d.noSite ? undefined : `https://www.${d.slug}-${city}.example/`,
    businessStatus: "OPERATIONAL",
  }));
  return { places };
}

async function demoScan(c: Candidate, run: PropertyRun): Promise<ScanOutcome> {
  const d = DEMO.find((x) => c.placeId.includes(x.slug));
  if (!d || d.error) return { kind: "error", why: "HTTP 500 (demo)" };
  if (!d.email) return { kind: "no_email", why: "contact form only (demo)" };
  const city = c.city.toLowerCase().replace(/[^a-z]+/g, "-");
  const email = d.email.replace(".example", `-${city}.example`);
  const siteName = d.slug.replace(/-/g, " ").replace(/\b\w/g, (m) => m.toUpperCase()) + " (demo)";
  const base = {
    placeId: c.placeId,
    agentName: d.slug === "saguaro-home-advisors" ? "Maria Lopez" : undefined,
    siteName,
    brokerage: undefined,
    city: c.city,
    state: run.params.state,
    term: c.term,
    email,
    emailType: (email.startsWith("info@") ? "Office" : email.startsWith("team@") ? "Team" : "Personal") as SavedAgent["emailType"],
    emailPage: `${c.website}contact`,
    emailCheck: EMAIL_CHECK_LABEL,
    phone: "(480) 555-0100",
    website: c.website,
    siteKey: hostOf(c.website) ?? c.website,
    homeSearch: true,
    leadForm: true,
    agentsListed: 1,
    pages: 3,
    review: false,
    foundAt: Date.now(),
    runId: run.id,
    demo: true,
  } satisfies Omit<SavedAgent, "score" | "scoreLines">;
  const s = scoreSaved(base);
  return { kind: "email", agent: { ...base, score: s.score, scoreLines: s.lines } };
}
