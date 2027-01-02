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
  kv: (key: string) => `af:kv:${key}`,
};

const PLACE_CHUNK = 200;

/** String values from an HMGET reply: an array (raw mode) or a field→value object. */
export function rawValues(reply: unknown): string[] {
  if (!reply) return [];
  const vals = Array.isArray(reply) ? reply : Object.values(reply as Record<string, unknown>);
  return vals.filter((v): v is string => typeof v === "string" && v.length > 0);
}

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

  async getPlaceIds(runId: string) {
    return (await this.redis.hkeys(K.places(runId))) as string[];
  }

  /**
   * All places of a run. Reads ids first, then values in chunks, so no single Upstash
   * response gets large. (With automaticDeserialization off, HGETALL returns a flat
   * [field, value, …] array — parsing that as an object broke cleaning before.)
   */
  async getPlaces(runId: string) {
    const ids = await this.getPlaceIds(runId);
    const out: Agency[] = [];
    for (let i = 0; i < ids.length; i += PLACE_CHUNK) {
      out.push(...(await this.getPlacesByIds(runId, ids.slice(i, i + PLACE_CHUNK))));
    }
    return out;
  }

  async getPlacesByIds(runId: string, ids: string[]) {
    if (!ids.length) return [];
    const out: Agency[] = [];
    for (let i = 0; i < ids.length; i += PLACE_CHUNK) {
      const chunk = ids.slice(i, i + PLACE_CHUNK);
      const vals = await this.redis.hmget<Record<string, unknown>>(K.places(runId), ...chunk);
      for (const v of rawValues(vals)) out.push(JSON.parse(v) as Agency);
    }
    return out;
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
      const vals = await this.redis.hmget<Record<string, unknown>>(K.statuses, ...chunk);
      if (!vals) continue;
      // Raw mode returns values in request order; object mode returns field → value.
      if (Array.isArray(vals)) chunk.forEach((id, j) => vals[j] && (out[id] = vals[j] as LeadStatus));
      else for (const [id, v] of Object.entries(vals as Record<string, string | null>)) if (v) out[id] = v as LeadStatus;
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

  async getJson<T>(key: string) {
    const raw = await this.redis.get<string>(K.kv(key));
    return raw ? (JSON.parse(raw) as T) : null;
  }

  async setJson(key: string, value: unknown, ttlSeconds?: number) {
    if (ttlSeconds) await this.redis.set(K.kv(key), JSON.stringify(value), { ex: ttlSeconds });
    else await this.redis.set(K.kv(key), JSON.stringify(value));
  }

  async incrKey(key: string, n: number, ttlSeconds?: number) {
    const v = await this.redis.incrby(K.kv(key), n);
    if (ttlSeconds && v === n) await this.redis.expire(K.kv(key), ttlSeconds);
    return v;
  }

  async hGetMany(key: string, fields: string[]) {
    const out: Record<string, string> = {};
    for (let i = 0; i < fields.length; i += PLACE_CHUNK) {
      const chunk = fields.slice(i, i + PLACE_CHUNK);
      if (!chunk.length) continue;
      const reply = (await this.redis.hmget(K.kv(key), ...chunk)) as unknown;
      chunk.forEach((f, j) => {
        const v = Array.isArray(reply) ? reply[j] : (reply as Record<string, unknown> | null)?.[f];
        if (typeof v === "string" && v.length) out[f] = v;
      });
    }
    return out;
  }

  async hSetMany(key: string, values: Record<string, string>) {
    const entries = Object.entries(values);
    for (let i = 0; i < entries.length; i += PLACE_CHUNK) {
      await this.redis.hset(K.kv(key), Object.fromEntries(entries.slice(i, i + PLACE_CHUNK)));
    }
  }

  async hDel(key: string, fields: string[]) {
    for (let i = 0; i < fields.length; i += PLACE_CHUNK) {
      const chunk = fields.slice(i, i + PLACE_CHUNK);
      if (chunk.length) await this.redis.hdel(K.kv(key), ...chunk);
    }
  }

  async hKeys(key: string) {
    return ((await this.redis.hkeys(K.kv(key))) as string[]) ?? [];
  }

  async hLen(key: string) {
    return Number(await this.redis.hlen(K.kv(key))) || 0;
  }

  async delKey(key: string) {
    await this.redis.del(K.kv(key));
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
