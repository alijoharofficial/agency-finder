import { Redis } from "@upstash/redis";
import type { Agency, LeadStatus, Run, RunSummary } from "@/lib/types";
import { toSummary } from "@/lib/types";
import type { Store } from "./types";

const K = {
  run: (id: string) => `af:run:${id}`,
  runSummary: (id: string) => `af:runsum:${id}`,
  runIndex: "af:runs",
  places: (id: string) => `af:run:${id}:places`,
  known: "af:known-places",
  statuses: "af:statuses",
  usage: (month: string) => `af:usage:${month}`,
  lock: (key: string) => `af:lock:${key}`,
  rate: (key: string) => `af:rate:${key}`,
};

/** Upstash Redis (Vercel Marketplace) implementation. Values are stored as JSON strings. */
export class RedisStore implements Store {
  readonly kind = "redis" as const;
  private redis: Redis;

  constructor(url: string, token: string, private placesTtlSeconds: number) {
    this.redis = new Redis({ url, token, automaticDeserialization: false });
  }

  async ping() {
    try {
      return (await this.redis.ping()) === "PONG";
    } catch {
      return false;
    }
  }

  async getRun(id: string) {
    const raw = await this.redis.get<string>(K.run(id));
    return raw ? (JSON.parse(raw) as Run) : null;
  }

  async saveRun(run: Run) {
    const r = { ...run, updatedAt: Date.now() };
    const p = this.redis.pipeline();
    p.set(K.run(r.id), JSON.stringify(r));
    p.set(K.runSummary(r.id), JSON.stringify(toSummary(r)));
    p.zadd(K.runIndex, { score: r.createdAt, member: r.id });
    await p.exec();
  }

  async listRuns(limit = 100): Promise<RunSummary[]> {
    const ids = await this.redis.zrange<string[]>(K.runIndex, 0, limit - 1, { rev: true });
    if (!ids.length) return [];
    const raws = await this.redis.mget<(string | null)[]>(...ids.map(K.runSummary));
    return raws.filter((r): r is string => Boolean(r)).map((r) => JSON.parse(r) as RunSummary);
  }

  async upsertPlaces(runId: string, places: Agency[]) {
    if (!places.length) return;
    const data: Record<string, string> = {};
    for (const p of places) data[p.placeId] = JSON.stringify(p);
    const pipe = this.redis.pipeline();
    pipe.hset(K.places(runId), data);
    // Google Places content is not cached long-term (see README → Terms).
    pipe.expire(K.places(runId), this.placesTtlSeconds);
    await pipe.exec();
  }

  async getPlaces(runId: string) {
    const all = await this.redis.hgetall<Record<string, string>>(K.places(runId));
    if (!all) return [];
    return Object.values(all).map((v) => JSON.parse(v) as Agency);
  }

  async getPlacesByIds(runId: string, ids: string[]) {
    if (!ids.length) return [];
    const vals = await this.redis.hmget<Record<string, string | null>>(K.places(runId), ...ids);
    if (!vals) return [];
    return Object.values(vals)
      .filter((v): v is string => Boolean(v))
      .map((v) => JSON.parse(v) as Agency);
  }

  async deletePlaces(runId: string, ids: string[]) {
    if (!ids.length) return;
    await this.redis.hdel(K.places(runId), ...ids);
  }

  async filterKnown(ids: string[]) {
    if (!ids.length) return new Set<string>();
    const res = await this.redis.smismember(K.known, ids);
    return new Set(ids.filter((_, i) => Number(res[i]) === 1));
  }

  async addKnown(ids: string[]) {
    if (!ids.length) return;
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500);
      await this.redis.sadd(K.known, chunk[0], ...chunk.slice(1));
    }
  }

  async getStatuses(ids: string[]) {
    const out: Record<string, LeadStatus> = {};
    if (!ids.length) return out;
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500);
      const vals = await this.redis.hmget<Record<string, string | null>>(K.statuses, ...chunk);
      if (!vals) continue;
      for (const [id, v] of Object.entries(vals)) if (v) out[id] = v as LeadStatus;
    }
    return out;
  }

  async setStatus(placeId: string, status: LeadStatus) {
    await this.redis.hset(K.statuses, { [placeId]: status });
  }

  async getUsage(month: string) {
    const v = await this.redis.get<string>(K.usage(month));
    return v ? Number(v) : 0;
  }

  async incrUsage(month: string, n: number) {
    const v = await this.redis.incrby(K.usage(month), n);
    // Keep counters ~13 months for history.
    if (v === n) await this.redis.expire(K.usage(month), 60 * 60 * 24 * 400);
    return v;
  }

  async acquireLock(key: string, ttlSeconds: number) {
    const res = await this.redis.set(K.lock(key), "1", { nx: true, ex: ttlSeconds });
    return res === "OK";
  }

  async releaseLock(key: string) {
    await this.redis.del(K.lock(key));
  }

  async rateLimit(key: string, limit: number, windowSeconds: number) {
    const k = K.rate(key);
    const count = await this.redis.incr(k);
    if (count === 1) await this.redis.expire(k, windowSeconds);
    if (count <= limit) return { ok: true, retryAfter: 0 };
    const ttl = await this.redis.ttl(k);
    return { ok: false, retryAfter: ttl > 0 ? ttl : windowSeconds };
  }
}
