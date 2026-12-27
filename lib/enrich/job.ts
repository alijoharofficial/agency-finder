import "server-only";
import { checkMx } from "@/lib/crawler/mx";
import { splitName } from "@/lib/crawler/people";
import { mapLimit } from "@/lib/crawler/scan";
import { demoMx } from "@/lib/places/demo";
import { applyMx, scanAgency } from "@/lib/pipeline/shared";
import { getStore } from "@/lib/storage";
import type { Agency, JobStats, Provider, Run } from "@/lib/types";
import { cacheGet, cacheSet } from "./cache";
import { isUnavailable, markUnavailable, providerConfigured, refundCredits, reserveCredits } from "./ledger";
import { ProviderError } from "./providers/common";
import { hunterDomainSearch, hunterEmailFinder, type FoundEmail } from "./providers/hunter";
import { serperSearch } from "./providers/serper";
import { snovEmailFinder } from "./providers/snov";
import { leadScore } from "./score";
import { enrichAgency, type WaterfallDeps } from "./waterfall";

const ENRICH_BATCH = 5;

/** Top-N agencies by lead score that don't already have a verified/likely decision-maker. */
export function buildEnrichQueue(_run: Run, places: Agency[], limit: number): string[] {
  return places
    .filter((p) => !p.dm || (p.dm.status !== "verified" && p.dm.status !== "likely"))
    .map((p) => ({ id: p.placeId, score: leadScore(p), reviews: p.reviewCount ?? 0 }))
    .sort((a, b) => b.score - a.score || b.reviews - a.reviews)
    .slice(0, limit)
    .map((x) => x.id);
}

/**
 * Wrap a provider call with the rules: configured? cached? unavailable this month? credits left?
 * Refund when nothing billable came back; disable the provider for the month on fatal errors.
 */
export async function gated<T>(
  provider: Provider,
  cacheKey: string,
  stats: JobStats,
  note: (m: string) => void,
  call: () => Promise<T | null | "pending">,
  billable: (v: T | null) => boolean,
): Promise<T | null> {
  if (!providerConfigured(provider)) return null;
  const hit = await cacheGet<T | null>(provider, cacheKey);
  if (hit) {
    note(`${provider}: cached result reused`);
    return hit.value;
  }
  if (await isUnavailable(provider)) {
    note(`${provider}: unavailable this month — skipped`);
    return null;
  }
  if (!(await reserveCredits(provider, 1))) {
    note(`${provider}: monthly credit limit reached — skipped`);
    return null;
  }
  try {
    const v = await call();
    if (v === "pending") {
      await refundCredits(provider, 1);
      note(`${provider}: still processing — will retry next time`);
      return null;
    }
    await cacheSet(provider, cacheKey, v);
    if (billable(v)) stats.credits[provider] = (stats.credits[provider] ?? 0) + 1;
    else await refundCredits(provider, 1);
    return v;
  } catch (err) {
    await refundCredits(provider, 1);
    const msg = (err as Error).message;
    if (err instanceof ProviderError && err.fatal) {
      await markUnavailable(provider, msg);
      note(`${provider}: ${msg} — disabled until next month`);
    } else note(`${provider}: ${msg}`);
    console.error(`[enrich] provider=${provider} key="${cacheKey}" error=${msg}`);
    return null;
  }
}

function makeDeps(run: Run, stats: JobStats, note: (m: string) => void): WaterfallDeps {
  const mx = async (d: string) => {
    if (!(d in run.mx)) run.mx[d] = run.demo ? demoMx(d) : await checkMx(d);
    return run.mx[d];
  };
  // Demo agencies are fictional: never spend real credits on them.
  if (run.demo) return { mx, note };
  const nameParts = (name: string) => {
    const n = splitName(name);
    return { first: n?.first ?? name, last: n?.last, full: name };
  };
  return {
    mx,
    note,
    serper: providerConfigured("serper")
      ? (agency) => gated("serper", `people:${agency}`, stats, note, () => serperSearch(agency), () => true)
      : undefined,
    hunterFinder: providerConfigured("hunter")
      ? (domain, name) =>
          gated<FoundEmail>("hunter", `finder:${domain}:${name}`, stats, note, () => hunterEmailFinder(domain, nameParts(name)), (v) => Boolean(v?.email))
      : undefined,
    hunterDomain: providerConfigured("hunter")
      ? (domain) => gated("hunter", `domain:${domain}`, stats, note, () => hunterDomainSearch(domain), (v) => Boolean(v?.people.length))
      : undefined,
    snovFinder: providerConfigured("snov")
      ? (domain, name) =>
          gated<FoundEmail>("snov", `finder:${domain}:${name}`, stats, note, () => snovEmailFinder(domain, nameParts(name)), (v) => Boolean(v?.email))
      : undefined,
  };
}

/** Enrich the next batch of 5 agencies (scanning their site first if it was never scanned). */
export async function stepEnrichJob(run: Run, deadline: number): Promise<Agency[]> {
  const store = getStore();
  const job = run.job!;
  const ids = job.queue.slice(job.done, job.done + ENRICH_BATCH);
  const places = await store.getPlacesByIds(run.id, ids);
  const stats = job.stats;
  const errors: string[] = [];

  const out = await mapLimit(places, ENRICH_BATCH, async (p0) => {
    let p = p0;
    if (p.website && p.scan === "pending" && Date.now() < deadline - 30_000) {
      p = await scanAgency(run, p);
      await applyMx(run, [p]);
      if (p0.scan === "pending" && p.scan !== "pending") run.counts.scanned++;
      run.counts.withEmail += Number(p.emails.length > 0) - Number(p0.emails.length > 0);
      run.counts.emails += p.emails.length - p0.emails.length;
    }
    const dm = await enrichAgency(p, makeDeps(run, stats, (m) => /error|failed|disabled|unavailable|limit/i.test(m) && errors.push(`${p.name}: ${m}`)));
    stats.processed++;
    if (dm.name && dm.title) stats.decisionMakers++;
    if (dm.status === "verified") stats.verified++;
    else if (dm.status === "likely") stats.likely++;
    else if (dm.status === "unverified_guess") stats.guesses++;
    else if (dm.status === "generic") stats.generic++;
    return { ...p, leadScore: leadScore(p), dm };
  });

  await store.upsertPlaces(run.id, out);
  job.done += ids.length;
  const { log } = await import("@/lib/pipeline/shared");
  for (const e of [...new Set(errors)].slice(0, 3)) log(run, `Enrichment: ${e}`, "warn");
  return out;
}
