import "server-only";
import { randomUUID } from "node:crypto";
import { config } from "@/lib/config";
import { checkMx } from "@/lib/crawler/mx";
import { splitName } from "@/lib/crawler/people";
import { keepValidEmails } from "@/lib/shared/email-rules";
import { scanWebsite } from "@/lib/crawler/scan";
import { baseDomain, hostOf } from "@/lib/crawler/extract";
import { gated } from "@/lib/enrich/job";
import { providerConfigured } from "@/lib/enrich/ledger";
import { hunterDomainSearch, type FoundEmail } from "@/lib/enrich/providers/hunter";
import { snovEmailFinder } from "@/lib/enrich/providers/snov";
import { mapProviderStatus } from "@/lib/enrich/waterfall";
import { RunError } from "@/lib/pipeline/errors";
import { GoogleCapError, refundGoogle, reserveGoogle, startable } from "@/lib/limits";
import { searchText } from "@/lib/places/google";
import { getStore } from "@/lib/storage";
import { DEFAULT_CENTER, emptyJobStats, type DmEmailStatus, type EmailPattern } from "@/lib/types";
import { demoCompanySite, demoJobs } from "./demo";
import { evaluateJob, type RawJob } from "./filter";
import { flagAgencyDuplicates, loadAgencyIndex, type AgencyIndex } from "./agency-index";
import { applyEnrichment, groupCompanies, jobEmailRank, jobTitleRank, rankJobEmails } from "./group";
import {
  bigBrandSignal,
  emailDomain,
  isJobBoardDomain,
  languageCheck,
  roleCheck,
  isRealPersonName,
  NEVER_ENRICH,
  titleProblem,
  tokenMatch,
  websiteMatch,
} from "./quality";
import { JSearchError, jsearchConfig, jsearchSearch, jsearchUsage, parseJSearchResponse, type JSearchRawResponse } from "./jsearch";
import { getJobRun, getProfile, saveJobRun } from "./store";
import {
  buildQueries,
  type CompanyEnrichment,
  type CompanyPerson,
  type EnrichmentFindings,
  type DatePosted,
  type JobCompany,
  type JobPosting,
  type JobProfile,
  type JobQuery,
  type JobRun,
  type JobTier,
} from "./types";

const LOCK_TTL_S = 70;
const lockKey = (id: string) => `jobs:${id}`;
/** Raw JSearch responses, kept 24 h so a run can be re-processed without new API calls. */
/** Raw JSearch responses are kept 7 days so a run can be re-processed with new rules (no new requests). */
const RAW_TTL_S = 7 * 24 * 3600;
export const rawKey = (id: string, index: number) => `jobs:raw:${id}:${index}`;

export interface SavedRawResponse extends JSearchRawResponse {
  at: number;
  q: string;
  remote: boolean;
}

export async function getSavedRaw(id: string, index: number) {
  return getStore().getJson<SavedRawResponse>(rawKey(id, index));
}

function log(run: JobRun, msg: string, level: "info" | "warn" | "error" = "info") {
  run.log.push({ at: Date.now(), msg, level });
  if (run.log.length > 80) run.log.splice(0, run.log.length - 80);
  (level === "error" ? console.error : level === "warn" ? console.warn : console.log)(`[jobs] run=${run.id} ${msg}`);
}

async function withLock<T>(id: string, fn: () => Promise<T>): Promise<T> {
  const store = getStore();
  if (!(await store.acquireLock(lockKey(id), LOCK_TTL_S))) throw new RunError("This Job Finder run is busy with another step — retrying shortly.", 409);
  try {
    return await fn();
  } finally {
    await store.releaseLock(lockKey(id));
  }
}

async function mustGet(id: string): Promise<JobRun> {
  const run = await getJobRun(id);
  if (!run) throw new RunError("Job Finder run not found (it may have expired).", 404);
  return run;
}

/** Create a run after checking its request count against what's left of the monthly JSearch allowance. */
export async function createJobRun(input: {
  keywords: string[];
  remoteQueries: string[];
  datePosted: DatePosted;
  employmentTypes?: string[];
  debug?: boolean;
}): Promise<JobRun> {
  const queries = buildQueries(input.keywords, input.remoteQueries);
  if (!queries.length) throw new RunError("Add at least one keyword or remote search.");
  const demo = !jsearchConfig.configured;
  if (!demo) {
    const u = await jsearchUsage();
    const canStart = input.debug ? u.left : startable(u.used, u.limit);
    if (!input.debug && canStart === 0) {
      throw new RunError(
        `JSearch is at ${u.used} of ${u.limit} requests this month (95 % or more) — new searches are blocked. Raise the JSearch limit in Settings if you still have quota, or wait for the 1st.`,
        409,
      );
    }
    if (queries.length > canStart) {
      throw new RunError(
        `This search needs ${queries.length} JSearch requests but only ${canStart} can start this month (${u.used} of ${u.limit} used). Remove some keywords or wait for the reset on the 1st.`,
        409,
      );
    }
  }
  const now = Date.now();
  const run: JobRun = {
    id: randomUUID().slice(0, 8) + now.toString(36),
    createdAt: now,
    updatedAt: now,
    status: "running",
    demo,
    params: {
      keywords: input.keywords,
      remoteQueries: input.remoteQueries,
      datePosted: input.datePosted,
      employmentTypes: input.employmentTypes?.length ? input.employmentTypes : undefined,
    },
    queries,
    errors: [],
    rawSaved: [],
    debug: input.debug || undefined,
    cursor: 0,
    requestsUsed: 0,
    log: [],
    rawCount: 0,
    duplicates: 0,
    postings: [],
    filtered: [],
    companies: [],
  };
  log(
    run,
    `Created: ${queries.length} searches (${queries.filter((q) => q.remote).length} remote), posted in the ${input.datePosted === "3days" ? "last 3 days" : `last ${input.datePosted}`}${demo ? " — demo data (JSEARCH_API_KEY not set)" : ""}.`,
  );
  await saveJobRun(run);
  return run;
}

/** Run the next JSearch query (one request per step, in order), filter its jobs and regroup companies. */
export async function stepJobRun(id: string): Promise<JobRun> {
  return withLock(id, async () => {
    const run = await mustGet(id);
    if (run.status !== "running") return run;
    const profile = await getProfile();
    const query = run.queries[run.cursor];
    if (!query) {
      run.status = "done";
      await saveJobRun(run);
      return run;
    }

    const index = run.cursor;
    let raws: RawJob[] = [];
    try {
      if (run.demo) {
        await new Promise((r) => setTimeout(r, 400));
        raws = demoJobs(query.q);
      } else {
        const res = await jsearchSearch({
          query: query.q,
          datePosted: run.params.datePosted,
          remote: query.remote,
          employmentTypes: run.params.employmentTypes,
        });
        run.requestsUsed++;
        await saveRaw(run, index, query, res);
        const parsed = parseJSearchResponse(res.httpStatus, res.body);
        if (!parsed.ok) {
          recordQueryError(run, query, parsed.error);
          run.cursor++;
          if (run.cursor >= run.queries.length) finish(run);
          await saveJobRun(run);
          return run;
        }
        raws = parsed.jobs;
      }
    } catch (err) {
      const e = err as Error;
      if (err instanceof JSearchError && err.status) run.requestsUsed++;
      if (err instanceof JSearchError && err.fatal) {
        run.status = "stopped";
        run.stopReason = e.message;
        recordQueryError(run, query, e.message);
        log(run, `Stopped at search ${run.cursor + 1} of ${run.queries.length}. Results so far are kept.`, "error");
        run.companies = groupCompanies(run.postings, profile.bigBrands, run.companies);
        await saveJobRun(run);
        return run;
      }
      recordQueryError(run, query, e.message);
      run.cursor++;
      if (run.cursor >= run.queries.length) finish(run);
      await saveJobRun(run);
      return run;
    }

    ingest(run, raws, query, profile, `Search ${run.cursor + 1}/${run.queries.length}`);
    run.cursor++;
    run.companies = groupCompanies(run.postings, profile.bigBrands, run.companies);
    if (run.cursor >= run.queries.length) finish(run);
    await saveJobRun(run);
    return run;
  });
}

async function saveRaw(run: JobRun, index: number, query: JobQuery, res: JSearchRawResponse) {
  try {
    const rec: SavedRawResponse = {
      ...res,
      at: Date.now(),
      q: query.q,
      remote: query.remote,
    };
    await getStore().setJson(rawKey(run.id, index), rec, RAW_TTL_S);
    run.rawSaved = [...new Set([...(run.rawSaved ?? []), index])].sort((x, y) => x - y);
  } catch (err) {
    log(run, `Could not save the raw response for "${query.q}": ${(err as Error).message}`, "warn");
  }
}

function recordQueryError(run: JobRun, query: JobQuery, message: string) {
  run.errors = [...(run.errors ?? []), { at: Date.now(), q: query.q, message }];
  log(run, `"${query.q}" failed: ${message}`, "error");
}

function finish(run: JobRun) {
  run.status = "done";
  const errs = run.errors?.length ?? 0;
  log(
    run,
    `Done: ${run.rawCount} jobs returned → ${run.postings.length} kept at ${run.companies.length} companies; ${run.filtered.length} filtered out; ${run.duplicates} duplicates removed${errs ? `; ${errs} search${errs === 1 ? "" : "es"} failed` : ""}.`,
    errs ? "warn" : "info",
  );
}

/** Dedupe by job_id across the run, then keep or filter each job. */
function ingest(run: JobRun, raws: RawJob[], query: JobQuery, profile: JobProfile, label: string) {
  const seen = new Set([...run.postings.map((p) => p.jobId), ...run.filtered.map((f) => f.jobId)]);
  let kept = 0;
  let removed = 0;
  let dupes = 0;
  for (const raw of raws) {
    const jid = raw.job_id ?? "";
    if (jid && seen.has(jid)) {
      dupes++;
      continue;
    }
    if (jid) seen.add(jid);
    const outcome = evaluateJob(raw, profile, query);
    if ("kept" in outcome) {
      run.postings.push(outcome.kept);
      kept++;
    } else {
      run.filtered.push(outcome.filtered);
      removed++;
    }
  }
  run.rawCount += raws.length;
  run.duplicates += dupes;
  log(run, `${label} "${query.q}": ${raws.length} jobs → ${kept} kept, ${removed} filtered out, ${dupes} duplicates.`);
}

/**
 * Rebuild a run from its saved raw responses (no API calls): re-parse, re-filter with the current
 * profile, regroup. Enrichment already done for a company is kept.
 */
export async function reprocessJobRun(id: string): Promise<JobRun> {
  const agencies = await loadAgencyIndex(true).catch(() => null);
  return withLock(id, async () => {
    const run = await mustGet(id);
    if (run.status === "running") throw new RunError("This run is still searching — stop it or let it finish first.", 409);
    if (run.demo) throw new RunError("Demo runs have no saved JSearch responses to re-process.", 400);
    const profile = await getProfile();
    const indexes = (run.rawSaved ?? []).filter((i) => i < run.queries.length);
    const saved = await Promise.all(indexes.map((i) => getSavedRaw(run.id, i)));
    const available = saved.filter((r): r is SavedRawResponse => r !== null);
    if (!available.length && !run.postings.length) throw new RunError("Nothing to re-process — no saved responses and no kept jobs.", 404);

    const before = snapshot(run);
    const filteredBefore = new Set(run.filtered.map((f) => f.jobId));
    const previous = run.companies;
    if (!available.length) {
      // Saved responses expired: re-check the stored jobs (title + first 300 chars of the description) instead.
      log(run, "Saved responses expired — re-checking the stored jobs instead (no new JSearch requests).", "warn");
      const keep: JobPosting[] = [];
      for (const p of run.postings) {
        const reason = roleCheck(p.title) ?? languageCheck(p.title, p.description ?? "");
        if (reason)
          run.filtered.push({
            jobId: p.jobId,
            title: p.title,
            employer: p.employer,
            location: p.city ?? p.location,
            reason,
          });
        else
          keep.push({
            ...p,
            bigHint: p.bigHint ?? bigBrandSignal(p.employer, p.description ?? "") ?? undefined,
          });
      }
      run.postings = keep;
      return finishReprocess(run, profile, previous, before, filteredBefore, agencies, 0);
    }
    run.postings = [];
    run.filtered = [];
    run.companies = [];
    run.errors = (run.errors ?? []).filter((e) => !indexes.some((i) => run.queries[i]?.q === e.q)); // keep errors of searches with no saved response
    run.rawCount = 0;
    run.duplicates = 0;
    log(run, `Re-processing ${available.length} saved response${available.length === 1 ? "" : "s"} (no new JSearch requests).`);
    for (const [n, rec] of saved.entries()) {
      const query = run.queries[indexes[n]];
      if (!rec) {
        log(run, `"${query.q}": saved response expired — skipped.`, "warn");
        continue;
      }
      const parsed = parseJSearchResponse(rec.httpStatus, rec.body);
      if (!parsed.ok) {
        recordQueryError(run, query, parsed.error);
        continue;
      }
      ingest(run, parsed.jobs, query, profile, `Saved ${indexes[n] + 1}/${run.queries.length}`);
    }
    return finishReprocess(run, profile, previous, before, filteredBefore, agencies, available.length);
  });
}

async function finishReprocess(
  run: JobRun,
  profile: JobProfile,
  previous: JobCompany[],
  before: ReturnType<typeof snapshot>,
  filteredBefore: Set<string>,
  agencies: AgencyIndex | null,
  responses: number,
): Promise<JobRun> {
  {
    run.companies = groupCompanies(run.postings, profile.bigBrands, previous);
    const dupes = agencies ? flagAgencyDuplicates(run.companies, agencies) : 0;
    if (agencies)
      log(
        run,
        `Agency outreach check: ${dupes} compan${dupes === 1 ? "y" : "ies"} already in your Agency Finder lists (${agencies.agencies} agencies in ${agencies.runs} runs).`,
      );
    else log(run, "Agency outreach check skipped (could not read Agency Finder data).", "warn");

    const after = snapshot(run);
    const newlyFiltered: Record<string, number> = {};
    for (const f of run.filtered) {
      if (filteredBefore.has(f.jobId)) continue;
      const k = f.reason.replace(/\s*\(.*$/, "").replace(/^Requires .*/, "Requires another language");
      newlyFiltered[k] = (newlyFiltered[k] ?? 0) + 1;
    }
    const ids = new Set([...before.rows.keys(), ...after.rows.keys()]);
    let changed = 0;
    let added = 0;
    let removed = 0;
    const examples: string[] = [];
    for (const cid of ids) {
      const b = before.rows.get(cid);
      const a = after.rows.get(cid);
      if (!b) added++;
      else if (!a) {
        removed++;
        if (examples.length < 12) examples.push(`${b.name}: removed (all its jobs now filtered out)`);
      } else if (b.key !== a.key) {
        changed++;
        if (examples.length < 12) examples.push(`${a.name}: ${describeChange(b, a)}`);
      }
    }
    run.lastReprocess = {
      at: Date.now(),
      responses,
      before: before.totals,
      after: after.totals,
      changed,
      added,
      removed,
      newlyFiltered,
      examples,
    };
    run.reprocessedAt = Date.now();
    finish(run);
    log(run, `Re-process: ${changed} companies changed, ${removed} removed, ${added} added.`);
    await saveJobRun(run);
    return run;
  }
}

interface Row {
  name: string;
  tier: string;
  label: string;
  contact: string;
  confidence: string;
  flags: string;
  key: string;
}

function snapshot(run: JobRun) {
  const rows = new Map<string, Row>();
  const tiers: Partial<Record<JobTier, number>> = {};
  for (const c of run.companies) {
    tiers[c.tier] = (tiers[c.tier] ?? 0) + 1;
    const contact = c.enrich?.person?.email ?? c.enrich?.inbox ?? c.enrich?.emails[0] ?? "";
    const r = {
      name: c.name,
      tier: c.tier,
      label: c.label,
      contact,
      confidence: c.confidence ?? "",
      flags: (c.flags ?? []).join(","),
    };
    rows.set(c.id, { ...r, key: JSON.stringify(r) });
  }
  return {
    rows,
    totals: {
      jobs: run.rawCount,
      kept: run.postings.length,
      filtered: run.filtered.length,
      companies: run.companies.length,
      tiers,
    },
  };
}

function describeChange(b: Row, a: Row): string {
  const parts: string[] = [];
  if (b.label !== a.label) parts.push(`${b.label} → ${a.label}`);
  if (b.tier !== a.tier) parts.push(`tier ${b.tier} → ${a.tier}`);
  if (b.contact !== a.contact) parts.push(a.contact ? `contact ${b.contact || "none"} → ${a.contact}` : `contact ${b.contact} dropped`);
  if (b.confidence !== a.confidence && a.confidence) parts.push(`${a.confidence} confidence`);
  if (b.flags !== a.flags && a.flags) parts.push(a.flags);
  return parts.join(", ");
}

export async function stopJobRun(id: string): Promise<JobRun> {
  return withLock(id, async () => {
    const run = await mustGet(id);
    if (run.status === "running") {
      run.status = "stopped";
      run.stopReason = "Stopped by you";
      log(run, `Stopped by you after ${run.cursor} of ${run.queries.length} searches. Results so far are kept.`, "warn");
      await saveJobRun(run);
    }
    return run;
  });
}

/** Re-apply the current profile (big-brand list, labels) to a finished run's companies. */
export async function regroupJobRun(id: string): Promise<JobRun> {
  return withLock(id, async () => {
    const run = await mustGet(id);
    const profile = await getProfile();
    run.companies = groupCompanies(run.postings, profile.bigBrands, run.companies);
    await saveJobRun(run);
    return run;
  });
}

// ─── Enrichment ────────────────────────────────────────────────────────────────

const PLACE_FIELDS = "places.id,places.displayName,places.formattedAddress,places.nationalPhoneNumber,places.websiteUri,places.googleMapsUri";

/** One Places Text Search "<company> Kuala Lumpur" (counted against the Google caps like any other request). */
async function placesLookup(
  name: string,
  notes: string[],
): Promise<{
  name?: string;
  website?: string;
  phone?: string;
  address?: string;
  mapsUrl?: string;
} | null> {
  if (config.demoMode) {
    notes.push("Google Places not connected — used the employer website from the job post");
    return null;
  }
  let reserved = false;
  try {
    const res = await searchText({
      keyword: `${name} Kuala Lumpur`,
      cell: {
        lat: DEFAULT_CENTER.lat,
        lng: DEFAULT_CENTER.lng,
        radiusM: 50000,
      },
      pageSize: 1,
      fieldMask: PLACE_FIELDS,
      maxRetries: 1,
      beforeRequest: async () => {
        try {
          await reserveGoogle("jobs", "search");
        } catch (e) {
          if (e instanceof GoogleCapError) throw new RunError("Google monthly request cap reached", 429);
          throw e;
        }
        reserved = true;
      },
      afterFailure: async () => {
        if (reserved) {
          reserved = false;
          await refundGoogle("jobs", "search");
        }
      },
    });
    const p = res.places[0];
    if (!p) {
      notes.push("Google Places: no match");
      return null;
    }
    notes.push(`Google Places: ${p.displayName?.text ?? "match"}`);
    return {
      name: p.displayName?.text,
      website: p.websiteUri,
      phone: p.nationalPhoneNumber,
      address: p.formattedAddress,
      mapsUrl: p.googleMapsUri,
    };
  } catch (err) {
    notes.push(`Google Places: ${(err as Error).message}`);
    return null;
  }
}

interface Candidate extends CompanyPerson {
  rank: number;
}

const STATUS_RANK: Record<DmEmailStatus, number> = {
  verified: 0,
  likely: 1,
  unverified_guess: 2,
  generic: 3,
  none: 4,
};

/**
 * Enrich one company: Places (website/phone/address) → website scan (emails, named people), checked
 * with the shared email rules. Hunter Domain Search → Snov.io finder only when `useCredits` is set
 * (a separate, confirmed click — never automatic). Emails are never guessed. Never throws for provider errors.
 */
export async function enrichJobCompany(runId: string, companyId: string, opts: { includeBigBrand?: boolean; useCredits?: boolean } = {}): Promise<JobCompany> {
  const agencies = await loadAgencyIndex().catch(() => null);
  return withLock(runId, async () => {
    const run = await mustGet(runId);
    const idx = run.companies.findIndex((x) => x.id === companyId);
    const c = run.companies[idx];
    if (!c) throw new RunError("Company not found in this run.", 404);
    if (NEVER_ENRICH.includes(c.label)) throw new RunError(`${c.name} is a job board, not the employer — it is never enriched.`, 400);
    if (c.label === "Big brand" && !opts.includeBigBrand) throw new RunError(`${c.name} is a big brand — skipped by default (apply via the job link).`, 400);

    const notes: string[] = [];
    const stats = emptyJobStats();
    const note = (m: string) => notes.push(m);
    const jobs = run.postings.filter((p) => c.jobIds.includes(p.jobId));
    const employerWebsite = jobs.find((j) => j.employerWebsite)?.employerWebsite;

    const place = run.demo ? null : await placesLookup(c.name, notes);
    if (run.demo) notes.push("Demo run — no Google, Hunter or Snov.io credits used");
    // Google Places result only counts when its name matches the company.
    const placeOk = place?.name ? tokenMatch(c.name, place.name) >= 0.7 : false;
    if (place?.name && !placeOk) notes.push(`Google Places: "${place.name}" doesn't match — ignored`);
    let website = employerWebsite && !isJobBoardDomain(employerWebsite) ? employerWebsite : undefined;
    if (!website && placeOk && place?.website) website = place.website;

    // Website scan
    let emails: string[] = [];
    let people: { name: string; title: string; email?: string }[] = [];
    let pattern: EmailPattern | undefined;
    let siteTitle: string | undefined;
    const phone = place?.phone;
    if (website && run.demo) {
      const site = demoCompanySite(baseDomain(hostOf(website) ?? ""));
      emails = site.emails;
      people = site.people ?? [];
      notes.push(`Website (demo): ${emails.length} email(s), ${people.length} named people`);
    } else if (website) {
      try {
        const r = await scanWebsite(website);
        emails = r.emails.map((e) => e.address);
        people = r.people.map((p) => ({
          name: p.name,
          title: p.title,
          email: p.email,
        }));
        pattern = r.site.pattern;
        siteTitle = r.site.title;
        notes.push(`Website: ${emails.length} email(s), ${people.length} named people${r.note ? ` (${r.note})` : ""}`);
      } catch (err) {
        notes.push(`Website scan failed: ${(err as Error).message}`);
      }
    } else notes.push("No website found");

    // Only go further (Hunter, Snov.io) when the website really is this company's.
    const match = websiteMatch(c.name, website, employerWebsite, siteTitle);
    const domain = match.ok && website ? baseDomain(hostOf(website) ?? "") || undefined : undefined;
    if (website && !match.ok) notes.push(`Website not used: ${match.reason}`);

    // Shared email rules (own domain or personal mailbox, no role / builder / tracker address, MX).
    const mxCache = new Map<string, boolean | null>();
    const mxLookup = async (d: string) => (run.demo ? true : await checkMx(d));
    const mxOk = async (email: string) => (await keepValidEmails([email], { website }, mxLookup, mxCache)).valid.length > 0;
    const usable: string[] = [];
    if (domain) {
      const checked = await keepValidEmails(rankJobEmails(emails), { website }, mxLookup, mxCache);
      usable.push(...checked.valid);
      if (checked.rejected.length) notes.push(`Rejected: ${checked.rejected.slice(0, 3).map((r) => `${r.address} (${r.reason})`).join("; ")}`);
    }
    // Candidates: website people first, then Hunter Domain Search (marketing / HR / management) on the matched domain.
    const candidates: Candidate[] = domain
      ? people
          .filter((p) => isRealPersonName(p.name) && !titleProblem(p.title, c.name))
          .map((p) => ({
            name: p.name,
            title: p.title,
            email: p.email,
            status: p.email ? "verified" : undefined,
            source: "website",
            rank: jobTitleRank(p.title),
          }))
      : [];
    if (!opts.useCredits && !run.demo && (providerConfigured("hunter") || providerConfigured("snov"))) notes.push("Hunter / Snov.io not used (only when you choose “Use credits”)");
    if (opts.useCredits && domain && !run.demo && providerConfigured("hunter")) {
      const r = await gated(
        "hunter",
        `domain:${domain}:jobs`,
        stats,
        note,
        () => hunterDomainSearch(domain, "management,marketing,hr"),
        (v) => Boolean(v?.people.length),
      );
      if (r) {
        pattern ??= r.pattern;
        notes.push(`Hunter: ${r.people.length} people${r.pattern ? `, pattern ${r.pattern}` : ""}`);
        for (const p of r.people) {
          if (!p.name || jobEmailRank(p.email) !== 1) continue;
          if (!isRealPersonName(p.name) || titleProblem(p.title, c.name) || emailDomain(p.email) !== domain) continue;
          const status = mapProviderStatus(p.status, p.score);
          if (!status) continue;
          candidates.push({
            name: p.name,
            title: p.title,
            email: p.email,
            status,
            linkedin: p.linkedin,
            source: "hunter",
            rank: jobTitleRank(p.title),
          });
        }
      }
    }
    const best = candidates.filter((x) => x.rank <= 3).sort((a, b) => a.rank - b.rank || STATUS_RANK[a.status ?? "none"] - STATUS_RANK[b.status ?? "none"])[0];

    let person: CompanyPerson | undefined = best
      ? {
          name: best.name,
          title: best.title,
          email: best.email,
          status: best.status,
          linkedin: best.linkedin,
          source: best.source,
        }
      : undefined;
    if (person?.email && !(await mxOk(person.email))) person = { ...person, email: undefined, status: undefined };

    // Snov.io: confirm / find the chosen person's email when it is not verified yet.
    if (opts.useCredits && person && domain && person.status !== "verified" && !run.demo && providerConfigured("snov")) {
      const n = splitName(person.name);
      const r = await gated<FoundEmail>(
        "snov",
        `finder:${domain}:${person.name}`,
        stats,
        note,
        () =>
          snovEmailFinder(domain, {
            first: n?.first ?? person!.name,
            last: n?.last,
          }),
        (v) => Boolean(v?.email),
      );
      const status = r?.email ? mapProviderStatus(r.status) : null;
      if (r?.email && status && (await mxOk(r.email)) && STATUS_RANK[status] < STATUS_RANK[person.status ?? "none"]) {
        person = { ...person, email: r.email, status, source: "snov" };
        notes.push(`Snov.io: ${r.email} (${r.status ?? "no status"})`);
      } else if (r === null) notes.push("Snov.io: no email found");
    }

    // Never guessed: a named person without a published or provider email stays without one.

    const found: EnrichmentFindings = {
      website,
      siteTitle,
      placeName: place?.name,
      phone,
      address: place?.address,
      mapsUrl: place?.mapsUrl,
      emails: [...new Set([...(person?.email ? [person.email] : []), ...usable])],
      person,
    };
    const enrich: CompanyEnrichment = {
      at: Date.now(),
      found,
      emails: found.emails,
      notes: [...notes, ...(Object.keys(stats.credits).length ? [`Credits used: ${JSON.stringify(stats.credits)}`] : [])],
    };
    const next = applyEnrichment(c, enrich, employerWebsite);
    if (agencies) flagAgencyDuplicates([next], agencies);
    run.companies[idx] = next;
    const e = next.enrich!;
    log(
      run,
      `Enriched ${c.name}: ${next.tier} · ${next.confidence} confidence${next.needsCheck ? " · needs check" : ""}${e.person?.email ? ` · ${e.person.name} <${e.person.email}>` : e.inbox ? ` · ${e.inbox}` : e.phone ? " · phone only" : " · nothing found"}${next.flags?.length ? ` · ${next.flags.join(", ")}` : ""}`,
    );
    await saveJobRun(run);
    return next;
  });
}
