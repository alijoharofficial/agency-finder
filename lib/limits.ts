import "server-only";
import { config, currentMonthKey } from "@/lib/config";
import { getStore } from "@/lib/storage";

// Editable monthly limits (Settings). Stored in Upstash under af:kv:limits:monthly; each value
// falls back to its environment variable, so nothing changes until you save a new limit.
// New searches are blocked at BLOCK_AT of a limit; a running search may continue up to 100 %.

export const LIMIT_SERVICES = ["google", "jsearch", "hunter", "snov", "serper"] as const;
export type LimitService = (typeof LIMIT_SERVICES)[number];
export type MonthlyLimits = Record<LimitService, number>;

export const WARN_AT = 0.8;
export const BLOCK_AT = 0.95;

const KEY = "limits:monthly";

export function envLimits(): MonthlyLimits {
  const js = Number.parseInt(process.env.JSEARCH_MONTHLY_LIMIT ?? "", 10);
  return {
    google: config.maxRequestsPerMonth,
    jsearch: Number.isFinite(js) && js > 0 ? js : 200,
    hunter: config.hunterMonthlyLimit,
    snov: config.snovMonthlyLimit,
    serper: config.serperMonthlyLimit,
  };
}

export async function getLimits(): Promise<MonthlyLimits> {
  const saved = await getStore()
    .getJson<Partial<MonthlyLimits>>(KEY)
    .catch(() => null);
  const env = envLimits();
  const out = { ...env };
  for (const s of LIMIT_SERVICES) {
    const v = saved?.[s];
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) out[s] = Math.floor(v);
  }
  return out;
}

export async function limitFor(s: LimitService): Promise<number> {
  return (await getLimits())[s];
}

export async function saveLimits(next: Partial<MonthlyLimits>): Promise<MonthlyLimits> {
  const saved = (await getStore().getJson<Partial<MonthlyLimits>>(KEY)) ?? {};
  for (const s of LIMIT_SERVICES) {
    const v = next[s];
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) saved[s] = Math.floor(v);
  }
  await getStore().setJson(KEY, saved);
  return getLimits();
}

export type UsageLevel = "ok" | "warn" | "block";

export function usageLevel(used: number, limit: number): UsageLevel {
  if (!limit) return "block";
  const pct = used / limit;
  return pct >= BLOCK_AT ? "block" : pct >= WARN_AT ? "warn" : "ok";
}

/**
 * Requests a NEW search may plan: none once usage has reached 95 % of the limit, otherwise whatever is
 * left below the limit itself (a search that is already running may use up to the limit).
 */
export function startable(used: number, limit: number): number {
  if (!limit || used >= limit * BLOCK_AT) return 0;
  return Math.max(0, limit - used);
}

// ─── Google request counter by tool and type ─────────────────────────────────────────────

export const GOOGLE_TOOLS = ["agencies", "jobs", "property", "test"] as const;
export type GoogleTool = (typeof GOOGLE_TOOLS)[number];
export const GOOGLE_TYPES = ["search", "details"] as const;
export type GoogleType = (typeof GOOGLE_TYPES)[number];

const MONTH_TTL_S = 400 * 86400;
const breakdownKey = (tool: GoogleTool, type: GoogleType, month = currentMonthKey()) => `google:${month}:${tool}:${type}`;

/** Day key in Malaysia time (display only; Google's daily quota resets at midnight Pacific). */
export function googleDayKey(d = new Date()) {
  return `google:day:${new Date(d.getTime() + 8 * 3600_000).toISOString().slice(0, 10)}`;
}

export class GoogleCapError extends Error {
  constructor(public limit: number) {
    super(`Google monthly request limit reached (${limit}). It resets on the 1st — raise it in Settings if you have free quota left.`);
    this.name = "GoogleCapError";
  }
}

/**
 * Count one Google request before it is sent: the monthly total (same key as before, af:usage:YYYY-MM),
 * today's count and the per-tool / per-type breakdown. Throws GoogleCapError at 100 % of the limit.
 */
export async function reserveGoogle(tool: GoogleTool, type: GoogleType = "search"): Promise<void> {
  const store = getStore();
  const month = currentMonthKey();
  const limit = await limitFor("google");
  const total = await store.incrUsage(month, 1);
  if (total > limit) {
    await store.incrUsage(month, -1);
    throw new GoogleCapError(limit);
  }
  await Promise.all([store.incrKey(googleDayKey(), 1, 3 * 86400), store.incrKey(breakdownKey(tool, type, month), 1, MONTH_TTL_S)]);
}

/** Give a reserved request back (it failed before Google billed it). */
export async function refundGoogle(tool: GoogleTool, type: GoogleType = "search"): Promise<void> {
  const store = getStore();
  const month = currentMonthKey();
  await Promise.all([store.incrUsage(month, -1), store.incrKey(googleDayKey(), -1, 3 * 86400), store.incrKey(breakdownKey(tool, type, month), -1, MONTH_TTL_S)]);
}

export interface GoogleUsage {
  month: string;
  used: number;
  today: number | null;
  limit: number;
  /** Per tool and type. Requests made before this breakdown existed show as "earlier". */
  breakdown: { tool: GoogleTool | "earlier"; type: GoogleType; used: number }[];
}

export async function googleUsage(): Promise<GoogleUsage> {
  const store = getStore();
  const month = currentMonthKey();
  const pairs = GOOGLE_TOOLS.flatMap((tool) => GOOGLE_TYPES.map((type) => ({ tool, type })));
  const [used, today, limit, ...parts] = await Promise.all([
    store.getUsage(month),
    store.getJson<number>(googleDayKey()),
    limitFor("google"),
    ...pairs.map((p) => store.getJson<number>(breakdownKey(p.tool, p.type, month))),
  ]);
  const breakdown: GoogleUsage["breakdown"] = pairs.map((p, i) => ({ ...p, used: Number(parts[i] ?? 0) })).filter((b) => b.used > 0);
  const counted = breakdown.reduce((n, b) => n + b.used, 0);
  if (used > counted) breakdown.push({ tool: "earlier", type: "search", used: used - counted });
  return { month, used, today: today === null ? null : Number(today), limit, breakdown };
}
