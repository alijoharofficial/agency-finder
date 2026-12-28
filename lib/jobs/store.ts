import "server-only";
import { config } from "@/lib/config";
import { getStore } from "@/lib/storage";
import {
  DEFAULT_PROFILE,
  JOB_TYPES,
  WORK_SETUPS,
  jobRunSummary,
  type JobProfile,
  type JobRun,
  type JobRunSummary,
  BIG_BRANDS_V2,
  BRANDS_VERSION,
} from "./types";

// Job Finder persistence (Upstash Redis via the shared Store; in-memory fallback in dev).
// Runs keep Google Places fields (phone/address) from enrichment, so they expire with the same
// PLACES_DATA_TTL_DAYS as agency runs; the profile is kept indefinitely.

const PROFILE_KEY = "jobs:profile";
const RUN_KEY = (id: string) => `jobs:run:${id}`;
const INDEX_KEY = "jobs:runs";
const INDEX_MAX = 50;

const runTtl = () => config.placesDataTtlDays * 86400;

/** Saved profile merged over the defaults (new fields get their default). */
export async function getProfile(): Promise<JobProfile> {
  const saved = await getStore().getJson<Partial<JobProfile>>(PROFILE_KEY);
  const p = { ...DEFAULT_PROFILE, ...(saved ?? {}) };
  // Merge built-in big-brand additions into a saved list once (names you removed later stay removed).
  if (saved && (saved.brandsVersion ?? 1) < BRANDS_VERSION) {
    const have = new Set(p.bigBrands.map((b) => b.toLowerCase()));
    p.bigBrands = [...p.bigBrands, ...BIG_BRANDS_V2.filter((b) => !have.has(b.toLowerCase()))];
    p.brandsVersion = BRANDS_VERSION;
    await getStore().setJson(PROFILE_KEY, p);
  }
  p.workSetups = p.workSetups.filter((w) => (WORK_SETUPS as readonly string[]).includes(w));
  p.jobTypes = p.jobTypes.filter((t) => (JOB_TYPES as readonly string[]).includes(t));
  return p;
}

export async function saveProfile(p: JobProfile): Promise<void> {
  await getStore().setJson(PROFILE_KEY, {
    ...p,
    brandsVersion: BRANDS_VERSION,
  });
}

export async function getJobRun(id: string): Promise<JobRun | null> {
  return getStore().getJson<JobRun>(RUN_KEY(id));
}

export async function saveJobRun(run: JobRun): Promise<void> {
  const store = getStore();
  run.updatedAt = Date.now();
  await store.setJson(RUN_KEY(run.id), run, runTtl());
  const index = (await store.getJson<JobRunSummary[]>(INDEX_KEY)) ?? [];
  const next = [jobRunSummary(run), ...index.filter((s) => s.id !== run.id)].sort((a, b) => b.createdAt - a.createdAt).slice(0, INDEX_MAX);
  await store.setJson(INDEX_KEY, next);
}

/** Summaries of recent job runs whose data still exists. */
export async function listJobRuns(): Promise<JobRunSummary[]> {
  const index = (await getStore().getJson<JobRunSummary[]>(INDEX_KEY)) ?? [];
  const cutoff = Date.now() - runTtl() * 1000;
  return index.filter((s) => s.updatedAt > cutoff);
}
