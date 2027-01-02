import "server-only";
import { randomUUID } from "node:crypto";
import { config, currentMonthKey } from "@/lib/config";
import { mapLimit } from "@/lib/crawler/scan";
import { demoRawPlaces, DEMO_COUNT } from "@/lib/places/demo";
import { generateGrid, milesToKm } from "@/lib/places/geo";
import { explainPlacesError } from "@/lib/places/errors";
import { PlacesApiError, searchText } from "@/lib/places/google";
import { GoogleCapError, limitFor, refundGoogle, reserveGoogle, startable } from "@/lib/limits";
import { getStore } from "@/lib/storage";
import type { Agency, Run, RunParams, RunSummary, SearchTask } from "@/lib/types";
import { toSummary } from "@/lib/types";
import { dedupePlaces, dropReason, toAgency, type RawPlace } from "./clean";
import { notFound, RunError } from "./errors";
import { stepJob } from "./jobs";

export { notFound, RunError } from "./errors";
import { applyMx, log, scanAgency } from "./shared";

const SEARCH_BATCH = 10;
const SEARCH_CONCURRENCY = 4;
const DEMO_SEARCH_BATCH = 40;
const SCAN_BATCH = 5;
const SCAN_CONCURRENCY = 5;
const CLEAN_BATCH = 100;
const STEP_BUDGET_MS = 40_000;
const LOCK_TTL_S = 75;

class CapReached extends Error {
  constructor(public kind: "run" | "month") {
    super(kind === "run" ? "Per-run request cap reached" : "Monthly request cap reached");
  }
}

export interface Quota {
  month: string;
  usedThisMonth: number;
  maxPerRun: number;
  maxPerMonth: number;
  freeMonthly: number;
  remainingMonth: number;
  /** Requests a new search may still plan (blocked at 95 % of the monthly limit). */
  startable: number;
}

export { googleDayKey } from "@/lib/limits";

export async function getQuota(): Promise<Quota> {
  const month = currentMonthKey();
  const [used, maxPerMonth] = await Promise.all([getStore().getUsage(month), limitFor("google")]);
  return {
    month,
    usedThisMonth: used,
    maxPerRun: config.maxRequestsPerRun,
    maxPerMonth,
    freeMonthly: config.freeMonthlyRequests,
    remainingMonth: Math.max(0, maxPerMonth - used),
    startable: startable(used, maxPerMonth),
  };
}

const emptyCounts = () => ({
  raw: 0,
  kept: 0,
  droppedClosed: 0,
  droppedOutside: 0,
  droppedPrevious: 0,
  withWebsite: 0,
  scanned: 0,
  withEmail: 0,
  emails: 0,
});


/** Create a run after checking the request estimate against the hard caps. */
export async function createRun(params: RunParams): Promise<Run> {
  const demo = config.demoMode;
  const cells = generateGrid(params.center, milesToKm(params.radiusMiles), params.cellKm);
  if (!cells.length) throw new RunError("Search grid is empty — check centre and radius.");
  const planned = cells.length * params.keywords.length * params.maxPages;

  if (!demo) {
    const quota = await getQuota();
    if (planned > quota.maxPerRun) {
      throw new RunError(
        `This search needs up to ${planned} requests but MAX_REQUESTS_PER_RUN is ${quota.maxPerRun}. ` +
          `Reduce radius, keywords or pages, or increase the cell size.`,
        409,
      );
    }
    if (quota.startable === 0) {
      throw new RunError(
        `Google is at ${quota.usedThisMonth} of ${quota.maxPerMonth} requests this month (95 % or more) — new searches are blocked. ` +
          `Raise the Google limit in Settings if you still have free quota, or wait for the 1st.`,
        409,
      );
    }
    if (planned > quota.startable) {
      throw new RunError(
        `This search needs up to ${planned} requests but only ${quota.startable} are left this month ` +
          `(${quota.usedThisMonth} of ${quota.maxPerMonth} used this month). Reduce radius, keywords or pages.`,
        409,
      );
    }
  }

  const now = Date.now();
  const run: Run = {
    id: randomUUID().slice(0, 8) + now.toString(36),
    createdAt: now,
    updatedAt: now,
    params,
    demo,
    stage: "grid",
    status: "running",
    requestsUsed: 0,
    requestsPlanned: demo ? 0 : planned,
    counts: emptyCounts(),
    progress: { tasksDone: 0, tasksTotal: 0, scanDone: 0, scanTotal: 0, mxDone: 0, mxTotal: 0 },
    log: [],
    cells,
    tasks: [],
    taskCursor: 0,
    scanQueue: [],
    scanCursor: 0,
    mxQueue: [],
    mxCursor: 0,
    mx: {},
    seenIds: [],
  };
  log(run, demo ? "Demo mode: using sample Kuala Lumpur agencies (no API key connected)." : `Run created. Up to ${planned} Places requests planned.`);
  // Build the grid + search queue right away so the first batch call starts searching.
  stepGrid(run);
  await getStore().saveRun(run);
  console.log(`[run] created run=${run.id} demo=${demo} cells=${cells.length} keywords=${params.keywords.length} tasks=${run.tasks.length} planned=${planned} store=${getStore().kind}`);
  return run;
}

export interface StepResult {
  run: RunSummary;
  /** Places added or changed in this step. */
  places: Agency[];
  /** When true, `places` is the full list and replaces the client's copy. */
  replace?: boolean;
  /** Place ids removed in this step. */
  removed?: string[];
  busy?: boolean;
}

/** Advance a run by one small, idempotent batch. Safe to call repeatedly / concurrently. */
export async function stepRun(id: string): Promise<StepResult> {
  const store = getStore();
  const started = Date.now();
  const lockKey = `run:${id}`;
  if (!(await store.acquireLock(lockKey, LOCK_TTL_S))) {
    const run = await store.getRun(id);
    if (!run) throw notFound();
    console.log(`[step] run=${id} stage=${run.stage} busy=true (another batch holds the lock)`);
    return { run: toSummary(run), places: [], busy: true };
  }
  try {
    const run = await store.getRun(id);
    if (!run) throw notFound();
    if (run.status !== "running") {
      if (run.job?.status === "running") {
        const r = await stepJob(run, started + STEP_BUDGET_MS);
        await store.saveRun(run);
        const j = run.job;
        console.log(
          `[job] run=${id} kind=${j.kind} status=${j.status} batch=${r.places.length} done=${j.done}/${j.total} ` +
            `emails=${j.stats.emailsFound} dm=${j.stats.decisionMakers} verified=${j.stats.verified} credits=${JSON.stringify(j.stats.credits)} durationMs=${Date.now() - started}`,
        );
        return { run: toSummary(run), ...r };
      }
      console.log(`[step] run=${id} stage=${run.stage} status=${run.status} nothing to do`);
      return { run: toSummary(run), places: [] };
    }
    const stageBefore = run.stage;
    const cursorsBefore = run.taskCursor + run.scanCursor + (run.cleanCursor ?? 0);
    const requestsBefore = run.requestsUsed;

    const deadline = Date.now() + STEP_BUDGET_MS;
    let result: Omit<StepResult, "run">;
    try {
      switch (run.stage) {
        case "grid":
          result = stepGrid(run);
          break;
        case "searching":
          result = await stepSearch(run, deadline);
          break;
        case "cleaning":
          result = await stepClean(run);
          break;
        case "scanning":
          result = await stepScan(run);
          break;
        case "checking":
          // Legacy stage: MX checks now happen inline while scanning.
          finish(run);
          result = { places: [] };
          break;
        default:
          result = { places: [] };
      }
    } catch (err) {
      if (err instanceof RunError) throw err;
      console.error(`[step] run=${id} stage=${run.stage} failed`, err);
      run.status = "error";
      run.stage = "done";
      run.error = (err as Error).message;
      log(run, `Run failed: ${run.error}`, "error");
      result = { places: [] };
    }
    await store.saveRun(run);
    const batch = run.taskCursor + run.scanCursor + (run.cleanCursor ?? 0) - cursorsBefore;
    console.log(
      `[step] run=${id} stage=${stageBefore}->${run.stage} status=${run.status} batch=${batch} ` +
        `places=${result.places.length} removed=${result.removed?.length ?? 0} kept=${run.counts.kept} scanned=${run.counts.scanned} ` +
        `withEmail=${run.counts.withEmail} requests=${run.requestsUsed - requestsBefore} durationMs=${Date.now() - started}` +
        (run.error ? ` error="${run.error}"` : ""),
    );
    return { run: toSummary(run), ...result };
  } finally {
    await store.releaseLock(lockKey);
  }
}

function stepGrid(run: Run): Omit<StepResult, "run"> {
  const tasks: SearchTask[] = [];
  for (let c = 0; c < run.cells.length; c++) {
    for (const keyword of run.params.keywords) tasks.push({ cell: c, keyword, page: 1 });
  }
  run.tasks = tasks;
  run.taskCursor = 0;
  run.progress.tasksTotal = tasks.length;
  run.stage = "searching";
  log(run, `Grid ready: ${run.cells.length} cells × ${run.params.keywords.length} keywords = ${tasks.length} searches.`);
  return { places: [] };
}

async function stepSearch(run: Run, deadline: number): Promise<Omit<StepResult, "run">> {
  const store = getStore();
  const center = run.params.center;
  const radiusKm = milesToKm(run.params.radiusMiles);
  const found: { place: RawPlace; keyword: string }[] = [];
  let processed = 0;
  let stop: { kind: NonNullable<Run["capHit"]>; message: string } | undefined;

  if (run.demo) {
    const batch = run.tasks.slice(run.taskCursor, run.taskCursor + DEMO_SEARCH_BATCH);
    const demo = demoRawPlaces(center);
    batch.forEach((task, j) => {
      const taskIndex = run.taskCursor + j;
      demo.forEach((p, i) => {
        if (Math.floor((i * run.tasks.length) / DEMO_COUNT) === taskIndex) found.push({ place: p, keyword: task.keyword });
      });
    });
    processed = batch.length;
    await new Promise((r) => setTimeout(r, 450));
  } else {
    const maxRun = config.maxRequestsPerRun;
    // Reserve a slot before each attempt (keeps caps exact under concurrency) and hand it back
    // when the attempt fails, so only successful Google requests are counted.
    const reserve = async () => {
      if (stop) throw new CapReached(stop.kind === "month" ? "month" : "run");
      if (run.requestsUsed >= maxRun) throw new CapReached("run");
      run.requestsUsed++;
      try {
        await reserveGoogle("agencies", "search");
      } catch (e) {
        run.requestsUsed--;
        if (e instanceof GoogleCapError) throw new CapReached("month");
        throw e;
      }
    };
    const refund = async () => {
      run.requestsUsed = Math.max(0, run.requestsUsed - 1);
      await refundGoogle("agencies", "search");
    };

    const batch = run.tasks.slice(run.taskCursor, run.taskCursor + SEARCH_BATCH);
    const outcomes = await mapLimit(batch, SEARCH_CONCURRENCY, async (task) => {
      if (stop) return { task, skipped: true as const };
      if (Date.now() > deadline) return { task, skipped: true as const };
      try {
        const res = await searchText({
          keyword: task.keyword,
          cell: run.cells[task.cell],
          pageToken: task.pageToken,
          beforeRequest: reserve,
          afterFailure: refund,
          maxRetries: 2,
        });
        return { task, res };
      } catch (err) {
        const e = err as Error;
        // Stop the rest of this batch at once on caps, Google quota or key problems.
        if (e instanceof CapReached && !stop) {
          stop = { kind: e.kind, message: e.message };
        } else if (e instanceof PlacesApiError && e.status === 429 && !stop) {
          stop = { kind: "google", message: explainPlacesError(e).text };
        } else if (e instanceof PlacesApiError && (e.status === 400 || e.status === 401 || e.status === 403) && e.kind !== "other" && !stop) {
          stop = { kind: "auth", message: explainPlacesError(e).text };
        }
        return { task, err: e };
      }
    });

    for (const o of outcomes) {
      if ("skipped" in o) continue;
      if ("err" in o && o.err) {
        const isStop = o.err instanceof CapReached || (o.err instanceof PlacesApiError && o.err.stops);
        if (!isStop) {
          log(run, `Search "${o.task.keyword}" (cell ${o.task.cell + 1}) failed: ${o.err.message}`, "warn");
          console.error(`[search] run=${run.id} keyword="${o.task.keyword}" cell=${o.task.cell} error=${o.err.message}`);
        }
        processed++;
        continue;
      }
      if ("res" in o && o.res) {
        for (const place of o.res.places) found.push({ place, keyword: o.task.keyword });
        if (o.res.nextPageToken && o.task.page < run.params.maxPages) {
          run.tasks.push({ ...o.task, page: o.task.page + 1, pageToken: o.res.nextPageToken });
          run.progress.tasksTotal = run.tasks.length;
        }
      }
      processed++;
    }
    if (!stop) {
      // Without a stop every outcome is processed in order; skipped (deadline) ones stay queued.
      processed = 0;
      for (const o of outcomes) {
        if ("skipped" in o) break;
        processed++;
      }
    }
  }

  run.taskCursor += processed;
  run.progress.tasksDone = Math.min(run.taskCursor, run.tasks.length);
  run.counts.raw += found.length;

  // Clean as we go: closed / outside radius / seen in previous runs.
  const seen = new Set(run.seenIds);
  const candidates: Agency[] = [];
  const firstSight: string[] = [];
  for (const { place, keyword } of found) {
    const isNew = !seen.has(place.id);
    if (isNew) {
      seen.add(place.id);
      firstSight.push(place.id);
    }
    const reason = dropReason(place, center, radiusKm);
    if (reason) {
      if (isNew) {
        if (reason === "closed") run.counts.droppedClosed++;
        else run.counts.droppedOutside++;
      }
      continue;
    }
    const a = toAgency(place, center, keyword);
    if (a) candidates.push(a);
  }

  let keep = candidates;
  if (run.params.skipPrevious && candidates.length) {
    const known = await store.filterKnown([...new Set(candidates.map((c) => c.placeId))]);
    keep = candidates.filter((c) => !known.has(c.placeId));
    for (const id of known) if (firstSight.includes(id)) run.counts.droppedPrevious++;
  }
  run.seenIds = [...seen];

  let changed: Agency[] = [];
  if (keep.length) {
    const ids = [...new Set(keep.map((k) => k.placeId))];
    const existing = await store.getPlacesByIds(run.id, ids);
    changed = dedupePlaces(existing, keep);
    await store.upsertPlaces(run.id, changed);
    const newCount = ids.length - existing.length;
    run.counts.kept += newCount;
  }

  if (stop) {
    run.capHit = stop.kind;
    run.capMessage = stop.message;
    const why: Record<NonNullable<Run["capHit"]>, string> = {
      run: `MAX_REQUESTS_PER_RUN (${config.maxRequestsPerRun}) reached`,
      month: "Google monthly request limit reached (Settings → Free tier limits)",
      google: stop.message,
      auth: stop.message,
    };
    log(run, `Stopped searching: ${why[stop.kind]}. Keeping ${run.counts.kept} agencies found so far and continuing.`, stop.kind === "auth" ? "error" : "warn");
    console.error(`[search] run=${run.id} stopped kind=${stop.kind} message="${stop.message}"`);
    run.stage = "cleaning";
  } else if (run.taskCursor >= run.tasks.length) {
    log(run, `Searching complete: ${run.counts.raw} raw results, ${run.counts.kept} unique agencies kept.`);
    run.stage = "cleaning";
  }
  return { places: changed };
}

/**
 * Cleaning works from stored data in small batches (never the whole list in one request):
 * drop anything outside the radius, mark places without a website, remember place ids,
 * and collect the scan queue.
 */
async function stepClean(run: Run): Promise<Omit<StepResult, "run">> {
  const store = getStore();
  const radiusKm = milesToKm(run.params.radiusMiles);
  if (!run.cleanQueue) {
    run.cleanQueue = await store.getPlaceIds(run.id);
    run.cleanCursor = 0;
    run.cleanRemoved = 0;
    run.scanCandidates = [];
    run.counts.withWebsite = 0;
  }
  const ids = run.cleanQueue.slice(run.cleanCursor ?? 0, (run.cleanCursor ?? 0) + CLEAN_BATCH);
  const places = await store.getPlacesByIds(run.id, ids);

  const removed: string[] = [];
  const keep: Agency[] = [];
  for (const p of places) {
    if (p.distanceKm > radiusKm) {
      removed.push(p.placeId);
      continue;
    }
    if (!p.website) {
      p.scan = "skipped";
      p.scanNote = "No website";
    } else if (!run.params.scanWebsites && p.scan === "pending") {
      p.scanNote = "Not scanned yet — use “Scan emails”";
    }
    keep.push(p);
  }
  if (removed.length) await store.deletePlaces(run.id, removed);
  await store.addKnown(keep.map((p) => p.placeId));
  await store.upsertPlaces(run.id, keep);

  run.cleanRemoved = (run.cleanRemoved ?? 0) + removed.length;
  run.counts.withWebsite += keep.filter((p) => p.website).length;
  if (run.params.scanWebsites) {
    for (const p of keep) if (p.website && p.scan === "pending") run.scanCandidates!.push([p.placeId, p.reviewCount ?? 0]);
  }
  run.cleanCursor = (run.cleanCursor ?? 0) + ids.length;

  if (run.cleanCursor >= run.cleanQueue.length) {
    run.counts.kept = run.cleanQueue.length - run.cleanRemoved;
    run.scanQueue = (run.scanCandidates ?? []).sort((a, b) => b[1] - a[1]).map(([id]) => id);
    run.scanCursor = 0;
    run.progress.scanTotal = run.scanQueue.length;
    run.cleanQueue = undefined;
    run.scanCandidates = undefined;
    log(
      run,
      `Cleaned: ${run.counts.kept} agencies (dropped ${run.counts.droppedClosed} closed, ${run.counts.droppedOutside} outside radius, ${run.counts.droppedPrevious} seen before). ${run.counts.withWebsite} have a website.`,
    );
    if (run.scanQueue.length) run.stage = "scanning";
    else finish(run);
  }
  return { places: keep, removed };
}

async function stepScan(run: Run): Promise<Omit<StepResult, "run">> {
  const store = getStore();
  const ids = run.scanQueue.slice(run.scanCursor, run.scanCursor + SCAN_BATCH);
  const places = await store.getPlacesByIds(run.id, ids);

  const scanned = await mapLimit(places, SCAN_CONCURRENCY, (p) => scanAgency(run, p));
  await applyMx(run, scanned);

  await store.upsertPlaces(run.id, scanned);
  run.scanCursor += ids.length;
  run.progress.scanDone = run.scanCursor;
  run.counts.scanned += scanned.length;
  run.counts.withEmail += scanned.filter((p) => p.emails.length).length;
  run.counts.emails += scanned.reduce((n, p) => n + p.emails.length, 0);

  if (run.scanCursor >= run.scanQueue.length) {
    const bad = Object.values(run.mx).filter((v) => v === false).length;
    log(run, `Website scan complete: ${run.counts.withEmail} of ${run.counts.scanned} sites had an email (${bad} email domains without a mail server).`);
    finish(run);
  }
  return { places: scanned };
}

function finish(run: Run) {
  run.stage = "done";
  run.status = "done";
  log(run, `Done. ${run.counts.kept} agencies, ${run.counts.withEmail} with email.`);
}

/** Stop a run early; whatever was collected stays exportable. */
export async function stopRun(id: string): Promise<RunSummary> {
  const store = getStore();
  const run = await store.getRun(id);
  if (!run) throw notFound();
  if (run.job?.status === "running") {
    run.job.status = "stopped";
    run.job.finishedAt = Date.now();
    log(run, `${run.job.kind === "scan" ? "Email scan" : "Enrichment"} stopped by user after ${run.job.done} of ${run.job.total}.`, "warn");
    await store.saveRun(run);
  } else if (run.status === "running") {
    const places = await store.getPlaces(id);
    await store.addKnown(places.map((p) => p.placeId));
    run.counts.kept = places.length;
    run.status = "stopped";
    run.stage = "done";
    log(run, "Run stopped by user.", "warn");
    await store.saveRun(run);
  }
  return toSummary(run);
}
