import "server-only";
import { config } from "@/lib/config";
import { MemoryStore } from "./memory";
import { RedisStore } from "./redis";
import type { Store } from "./types";

let store: Store | null = null;

/** Redis when KV_/UPSTASH_ env vars are present, otherwise an in-memory fallback. */
export function getStore(): Store {
  if (store) return store;
  store = config.hasRedis
    ? new RedisStore(config.redisUrl, config.redisToken, config.placesDataTtlDays * 86400)
    : new MemoryStore();
  return store;
}

export type { Store, StoreKind } from "./types";
