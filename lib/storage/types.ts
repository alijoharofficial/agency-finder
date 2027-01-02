import type { Agency, LeadStatus, Run, RunSummary } from "@/lib/types";

export type StoreKind = "redis" | "memory";

/** Persistence for runs, places, lead statuses and usage counters. */
export interface Store {
  readonly kind: StoreKind;

  ping(): Promise<boolean>;

  // Runs
  getRun(id: string): Promise<Run | null>;
  saveRun(run: Run): Promise<void>;
  listRuns(limit?: number): Promise<RunSummary[]>;

  // Places (per run, keyed by place id)
  upsertPlaces(runId: string, places: Agency[]): Promise<void>;
  getPlaces(runId: string): Promise<Agency[]>;
  /** All place ids stored for a run (cheap — no place data). */
  getPlaceIds(runId: string): Promise<string[]>;
  getPlacesByIds(runId: string, ids: string[]): Promise<Agency[]>;
  deletePlaces(runId: string, ids: string[]): Promise<void>;

  // Place ids seen in any previous run (stored long-term, allowed by Google's terms)
  filterKnown(ids: string[]): Promise<Set<string>>;
  addKnown(ids: string[]): Promise<void>;

  // Lead statuses (global, by place id)
  getStatuses(ids: string[]): Promise<Record<string, LeadStatus>>;
  setStatus(placeId: string, status: LeadStatus): Promise<void>;

  // Monthly Google request counter
  getUsage(month: string): Promise<number>;
  /** Atomically add n and return the new total. */
  incrUsage(month: string, n: number): Promise<number>;

  // Small JSON values and counters (credit ledger, provider cache)
  getJson<T>(key: string): Promise<T | null>;
  setJson(key: string, value: unknown, ttlSeconds?: number): Promise<void>;
  /** Atomically add n to a counter and return the new value. */
  incrKey(key: string, n: number, ttlSeconds?: number): Promise<number>;

  // Hashes of small JSON strings under the kv prefix (Property Agent Finder seen list / saved agents)
  hGetMany(key: string, fields: string[]): Promise<Record<string, string>>;
  hSetMany(key: string, values: Record<string, string>): Promise<void>;
  hDel(key: string, fields: string[]): Promise<void>;
  hKeys(key: string): Promise<string[]>;
  hLen(key: string): Promise<number>;
  delKey(key: string): Promise<void>;

  // Coordination
  acquireLock(key: string, ttlSeconds: number): Promise<boolean>;
  releaseLock(key: string): Promise<void>;
  /** Fixed-window rate limit. Returns whether this hit is allowed. */
  rateLimit(key: string, limit: number, windowSeconds: number): Promise<{ ok: boolean; retryAfter: number }>;
}
