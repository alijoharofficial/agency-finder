import "server-only";
import { getStore } from "@/lib/storage";
import type { Agency, JobKind, Run, RunSummary } from "@/lib/types";
import { emptyJobStats, toSummary } from "@/lib/types";
import { mapLimit } from "@/lib/crawler/scan";
import { notFound, RunError } from "./errors";
import { applyMx, log, scanAgency } from "./shared";

const SCAN_JOB_BATCH = 5;
const LOCK_TTL_S = 75;

export interface StartJobOptions {
  /** Enrichment: how many top-scored agencies to process. */
  limit?: number;
}

/** Start a follow-up job on a finished run. Never calls Google. */
export async function startJob(id: string, kind: JobKind, opts: StartJobOptions = {}): Promise<RunSummary> {
  const store = getStore();
  const lockKey = `run:${id}`;
  if (!(await store.acquireLock(lockKey, LOCK_TTL_S))) throw new RunError("A batch for this run is in progress — try again in a few seconds.", 409);
  try {
    const run = await store.getRun(id);
    if (!run) throw notFound();
    if (run.status === "running") throw new RunError("Wait for the search to finish (or stop it) before starting this.", 409);
    if (run.job?.status === "running") {
      if (run.job.kind === kind) return toSummary(run); // already running — idempotent
      throw new RunError(`Another job (${run.job.kind}) is still running on this run. Stop it first.`, 409);
    }
    const places = await store.getPlaces(id);
    if (!places.length) {
      throw new RunError(
        run.counts.kept > 0
          ? "Agency details for this run have expired (Google data is kept for a limited time). Re-run the search."
          : "This run has no agencies to process.",
        409,
      );
    }
    run.counts.kept = places.length;
    run.counts.withWebsite = places.filter((p) => p.website).length;

    let queue: string[];
    if (kind === "scan") {
      // Every agency with a website; never-scanned first, then by review count.
      queue = places
        .filter((p) => p.website)
        .sort((a, b) => Number(b.scan === "pending") - Number(a.scan === "pending") || (b.reviewCount ?? 0) - (a.reviewCount ?? 0))
        .map((p) => p.placeId);
      if (!queue.length) throw new RunError("None of the agencies in this run has a website to scan.", 409);
      log(run, `Email scan started: ${queue.length} websites, ${SCAN_JOB_BATCH} per batch. Google is not called.`);
    } else {
      const { buildEnrichQueue } = await import("@/lib/enrich/job");
      queue = buildEnrichQueue(run, places, opts.limit ?? 25);
      if (!queue.length) throw new RunError("No agencies left to enrich in this run.", 409);
      log(run, `Decision-maker enrichment started for the top ${queue.length} agencies by lead score.`);
    }

    run.job = { kind, status: "running", queue, total: queue.length, done: 0, startedAt: Date.now(), stats: emptyJobStats() };
    await store.saveRun(run);
    console.log(`[job] run=${id} kind=${kind} started total=${queue.length}`);
    return toSummary(run);
  } finally {
    await store.releaseLock(lockKey);
  }
}

/** Advance the running job by one batch. Called from stepRun under the run lock. */
export async function stepJob(run: Run, deadline: number): Promise<{ places: Agency[] }> {
  const job = run.job!;
  try {
    const places = job.kind === "scan" ? await stepScanJob(run) : await (await import("@/lib/enrich/job")).stepEnrichJob(run, deadline);
    if (job.done >= job.total && job.status === "running") {
      job.status = "done";
      job.finishedAt = Date.now();
      if (job.kind === "enrich") {
        const all = await getStore().getPlaces(run.id);
        run.counts.decisionMakers = all.filter((p) => p.dm?.name).length;
      }
      const s = job.stats;
      log(
        run,
        job.kind === "scan"
          ? `Email scan complete: ${s.sitesWithEmail} of ${s.processed} sites had an email (${s.emailsFound} emails, ${s.peopleFound} named people).`
          : `Enrichment complete: ${s.decisionMakers} decision-makers, ${s.verified} verified, ${s.likely} likely, ${s.guesses} pattern guesses, ${s.generic} generic only.`,
      );
    }
    return { places };
  } catch (err) {
    console.error(`[job] run=${run.id} kind=${job.kind} failed`, err);
    job.status = "error";
    job.error = (err as Error).message;
    job.finishedAt = Date.now();
    log(run, `${job.kind === "scan" ? "Email scan" : "Enrichment"} failed: ${job.error}`, "error");
    return { places: [] };
  }
}

async function stepScanJob(run: Run): Promise<Agency[]> {
  const store = getStore();
  const job = run.job!;
  const ids = job.queue.slice(job.done, job.done + SCAN_JOB_BATCH);
  const before = await store.getPlacesByIds(run.id, ids);
  const scanned = await mapLimit(before, SCAN_JOB_BATCH, (p) => scanAgency(run, p));
  await applyMx(run, scanned);
  await store.upsertPlaces(run.id, scanned);

  before.forEach((b, i) => {
    const a = scanned[i];
    if (b.scan === "pending") run.counts.scanned++;
    run.counts.withEmail += Number(a.emails.length > 0) - Number(b.emails.length > 0);
    run.counts.emails += a.emails.length - b.emails.length;
    job.stats.processed++;
    job.stats.emailsFound += a.emails.length;
    job.stats.sitesWithEmail += Number(a.emails.length > 0);
    job.stats.peopleFound += a.people?.length ?? 0;
  });
  job.done += ids.length;
  return scanned;
}
