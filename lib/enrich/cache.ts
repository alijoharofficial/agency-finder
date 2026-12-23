import "server-only";
import { getStore } from "@/lib/storage";

// Every provider lookup is cached per domain/person so the same thing is never paid for twice.
const TTL_S = 180 * 86400;

const key = (provider: string, k: string) => `cache:${provider}:${k.toLowerCase().replace(/\s+/g, " ").trim()}`;

export async function cacheGet<T>(provider: string, k: string): Promise<{ value: T } | null> {
  return getStore().getJson<{ value: T }>(key(provider, k));
}

export async function cacheSet(provider: string, k: string, value: unknown) {
  await getStore().setJson(key(provider, k), { value }, TTL_S);
}
