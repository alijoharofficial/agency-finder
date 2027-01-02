import type { Agency, LeadStatus, Run, RunSummary } from "@/lib/types";
import { toSummary } from "@/lib/types";
import type { Store } from "./types";

interface MemoryState {
  runs: Map<string, Run>;
  places: Map<string, Map<string, Agency>>;
  known: Set<string>;
  statuses: Map<string, LeadStatus>;
  usage: Map<string, number>;
  locks: Map<string, number>;
  rate: Map<string, { count: number; resetAt: number }>;
  kv?: Map<string, { value: string; expiresAt?: number }>;
  hashes?: Map<string, Map<string, string>>;
}

// Survive hot reloads in dev and reuse within a warm serverless instance.
const g = globalThis as unknown as { __tech24MemoryStore?: MemoryState };
const state: MemoryState = (g.__tech24MemoryStore ??= {
  runs: new Map(),
  places: new Map(),
  known: new Set(),
  statuses: new Map(),
  usage: new Map(),
  locks: new Map(),
  rate: new Map(),
});

const clone = <T>(v: T): T => structuredClone(v);

/** Non-persistent fallback used when no Redis env vars are set. */
export class MemoryStore implements Store {
  readonly kind = "memory" as const;

  async ping() {
    return true;
  }

  async getRun(id: string) {
    const r = state.runs.get(id);
    return r ? clone(r) : null;
  }
  async saveRun(run: Run) {
    state.runs.set(run.id, clone({ ...run, updatedAt: Date.now() }));
  }
  async listRuns(limit = 100): Promise<RunSummary[]> {
    return [...state.runs.values()]
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit)
      .map((r) => clone(toSummary(r)));
  }

  private bucket(runId: string) {
    let b = state.places.get(runId);
    if (!b) state.places.set(runId, (b = new Map()));
    return b;
  }
  async upsertPlaces(runId: string, places: Agency[]) {
    const b = this.bucket(runId);
    for (const p of places) b.set(p.placeId, clone(p));
  }
  async getPlaces(runId: string) {
    return [...this.bucket(runId).values()].map(clone);
  }
  async getPlaceIds(runId: string) {
    return [...this.bucket(runId).keys()];
  }
  async getPlacesByIds(runId: string, ids: string[]) {
    const b = this.bucket(runId);
    return ids.map((id) => b.get(id)).filter((p): p is Agency => Boolean(p)).map(clone);
  }
  async deletePlaces(runId: string, ids: string[]) {
    const b = this.bucket(runId);
    for (const id of ids) b.delete(id);
  }

  async filterKnown(ids: string[]) {
    return new Set(ids.filter((id) => state.known.has(id)));
  }
  async addKnown(ids: string[]) {
    for (const id of ids) state.known.add(id);
  }

  async getStatuses(ids: string[]) {
    const out: Record<string, LeadStatus> = {};
    for (const id of ids) {
      const s = state.statuses.get(id);
      if (s) out[id] = s;
    }
    return out;
  }
  async setStatus(placeId: string, status: LeadStatus) {
    state.statuses.set(placeId, status);
  }

  async getUsage(month: string) {
    return state.usage.get(month) ?? 0;
  }
  async incrUsage(month: string, n: number) {
    const v = (state.usage.get(month) ?? 0) + n;
    state.usage.set(month, v);
    return v;
  }

  private kvMap() {
    return (state.kv ??= new Map());
  }
  private kvRead(key: string) {
    const e = this.kvMap().get(key);
    if (!e) return null;
    if (e.expiresAt && e.expiresAt < Date.now()) {
      this.kvMap().delete(key);
      return null;
    }
    return e.value;
  }
  async getJson<T>(key: string) {
    const v = this.kvRead(key);
    return v === null ? null : (JSON.parse(v) as T);
  }
  async setJson(key: string, value: unknown, ttlSeconds?: number) {
    this.kvMap().set(key, { value: JSON.stringify(value), expiresAt: ttlSeconds ? Date.now() + ttlSeconds * 1000 : undefined });
  }
  async incrKey(key: string, n: number, ttlSeconds?: number) {
    const cur = Number(this.kvRead(key) ?? "0") + n;
    const prev = this.kvMap().get(key);
    this.kvMap().set(key, { value: String(cur), expiresAt: prev?.expiresAt ?? (ttlSeconds ? Date.now() + ttlSeconds * 1000 : undefined) });
    return cur;
  }

  private hash(key: string) {
    const all = (state.hashes ??= new Map());
    let h = all.get(key);
    if (!h) all.set(key, (h = new Map()));
    return h;
  }
  async hGetMany(key: string, fields: string[]) {
    const h = this.hash(key);
    const out: Record<string, string> = {};
    for (const f of fields) {
      const v = h.get(f);
      if (v !== undefined) out[f] = v;
    }
    return out;
  }
  async hSetMany(key: string, values: Record<string, string>) {
    const h = this.hash(key);
    for (const [f, v] of Object.entries(values)) h.set(f, v);
  }
  async hDel(key: string, fields: string[]) {
    const h = this.hash(key);
    for (const f of fields) h.delete(f);
  }
  async hKeys(key: string) {
    return [...this.hash(key).keys()];
  }
  async hLen(key: string) {
    return this.hash(key).size;
  }
  async delKey(key: string) {
    state.hashes?.delete(key);
    this.kvMap().delete(key);
  }

  async acquireLock(key: string, ttlSeconds: number) {
    const now = Date.now();
    const until = state.locks.get(key);
    if (until && until > now) return false;
    state.locks.set(key, now + ttlSeconds * 1000);
    return true;
  }
  async releaseLock(key: string) {
    state.locks.delete(key);
  }

  async rateLimit(key: string, limit: number, windowSeconds: number) {
    const now = Date.now();
    const cur = state.rate.get(key);
    if (!cur || cur.resetAt <= now) {
      state.rate.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
      return { ok: true, retryAfter: 0 };
    }
    cur.count++;
    return { ok: cur.count <= limit, retryAfter: Math.ceil((cur.resetAt - now) / 1000) };
  }
}
