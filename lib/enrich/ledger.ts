import "server-only";
import { config, currentMonthKey } from "@/lib/config";
import { limitFor } from "@/lib/limits";
import { getStore } from "@/lib/storage";
import type { Provider } from "@/lib/types";
import { PROVIDERS } from "@/lib/types";

// Monthly credit ledger per provider (Upstash Redis when connected). Checked before every
// credit-using call; a provider that fails with 401/402/403/429 or a plan error is marked
// unavailable until the month ends.

const MONTH_TTL_S = 40 * 86400;

export interface ProviderState {
  provider: Provider;
  configured: boolean;
  month: string;
  used: number;
  limit: number;
  left: number;
  unavailable?: { reason: string; at: number };
}

export function providerConfigured(p: Provider): boolean {
  if (p === "hunter") return Boolean(config.hunterApiKey);
  if (p === "snov") return Boolean(config.snovClientId && config.snovClientSecret);
  return Boolean(config.serperApiKey);
}

/** Monthly limit: Settings value, else HUNTER_/SNOV_/SERPER_MONTHLY_LIMIT. */
export async function providerLimit(p: Provider): Promise<number> {
  return limitFor(p);
}

const usedKey = (p: Provider, month = currentMonthKey()) => `credits:${p}:${month}`;
const unavailableKey = (p: Provider, month = currentMonthKey()) => `unavailable:${p}:${month}`;

export async function providerState(p: Provider): Promise<ProviderState> {
  const store = getStore();
  const month = currentMonthKey();
  const [used, unavailable] = await Promise.all([
    store.getJson<number>(usedKey(p, month)),
    store.getJson<{ reason: string; at: number }>(unavailableKey(p, month)),
  ]);
  const limit = await providerLimit(p);
  const u = Number(used ?? 0);
  return { provider: p, configured: providerConfigured(p), month, used: u, limit, left: Math.max(0, limit - u), unavailable: unavailable ?? undefined };
}

export async function allProviderStates(): Promise<ProviderState[]> {
  return Promise.all(PROVIDERS.map(providerState));
}

/** Reserve n credits; false when the monthly limit would be exceeded or the provider is unavailable. */
export async function reserveCredits(p: Provider, n = 1): Promise<boolean> {
  const store = getStore();
  if (await store.getJson(unavailableKey(p))) return false;
  const total = await store.incrKey(usedKey(p), n, MONTH_TTL_S);
  if (total > (await providerLimit(p))) {
    await store.incrKey(usedKey(p), -n);
    return false;
  }
  return true;
}

export async function refundCredits(p: Provider, n = 1) {
  await getStore().incrKey(usedKey(p), -n);
}

export async function markUnavailable(p: Provider, reason: string) {
  await getStore().setJson(unavailableKey(p), { reason: reason.slice(0, 200), at: Date.now() }, MONTH_TTL_S);
}

export async function isUnavailable(p: Provider): Promise<boolean> {
  return Boolean(await getStore().getJson(unavailableKey(p)));
}
