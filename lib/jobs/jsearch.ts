import "server-only";
import { currentMonthKey } from "@/lib/config";
import { getStore } from "@/lib/storage";
import type { RawJob } from "./filter";
import { JSEARCH_MONTHLY_FREE, type DatePosted } from "./types";

// JSearch (OpenWeb Ninja) on RapidAPI. The key stays on the server: it is read from env here and
// sent only to jsearch.p.rapidapi.com — never logged, never returned to the browser.

const HOST = "jsearch.p.rapidapi.com";
const MONTH_TTL_S = 40 * 86400;

export const jsearchConfig = {
  get apiKey() {
    return process.env.JSEARCH_API_KEY?.trim() || "";
  },
  get configured() {
    return Boolean(this.apiKey);
  },
  /** Override only for local testing against a mock server. */
  get baseUrl() {
    return (process.env.JSEARCH_BASE_URL?.trim() || `https://${HOST}`).replace(/\/$/, "");
  },
  get monthlyLimit() {
    const n = Number.parseInt(process.env.JSEARCH_MONTHLY_LIMIT ?? "", 10);
    return Number.isFinite(n) && n > 0 ? n : JSEARCH_MONTHLY_FREE;
  },
};

export const jsearchUsageKey = (month = currentMonthKey()) => `jsearch:${month}`;

export interface JSearchUsage {
  month: string;
  used: number;
  limit: number;
  left: number;
  /** false = no counter stored yet this month. */
  tracked: boolean;
  configured: boolean;
}

export async function jsearchUsage(): Promise<JSearchUsage> {
  const month = currentMonthKey();
  const raw = await getStore().getJson<number>(jsearchUsageKey(month));
  const used = Number(raw ?? 0);
  const limit = jsearchConfig.monthlyLimit;
  return { month, used, limit, left: Math.max(0, limit - used), tracked: raw !== null, configured: jsearchConfig.configured };
}

export class JSearchError extends Error {
  constructor(
    message: string,
    public status: number,
    /** Quota / auth problems: stop the run. */
    public fatal: boolean,
  ) {
    super(message);
    this.name = "JSearchError";
  }
}

/**
 * One JSearch request (always num_pages=1). Counted in the monthly ledger before it is sent;
 * refused when the monthly limit is reached. Only a request that never reached RapidAPI
 * (network error) is given back.
 */
export async function jsearchSearch(opts: { query: string; datePosted: DatePosted; remote: boolean }): Promise<RawJob[]> {
  const store = getStore();
  const key = jsearchUsageKey();
  const total = await store.incrKey(key, 1, MONTH_TTL_S);
  if (total > jsearchConfig.monthlyLimit) {
    await store.incrKey(key, -1);
    throw new JSearchError(`JSearch monthly limit reached (${jsearchConfig.monthlyLimit} requests). It resets on the 1st.`, 429, true);
  }

  const url = new URL(`${jsearchConfig.baseUrl}/search`);
  url.searchParams.set("query", opts.query);
  url.searchParams.set("page", "1");
  url.searchParams.set("num_pages", "1");
  url.searchParams.set("country", "my");
  url.searchParams.set("date_posted", opts.datePosted);
  if (opts.remote) url.searchParams.set("work_from_home", "true");

  let res: Response;
  try {
    res = await fetch(url, {
      headers: { "X-RapidAPI-Key": jsearchConfig.apiKey, "X-RapidAPI-Host": HOST },
      signal: AbortSignal.timeout(25_000),
      cache: "no-store",
    });
  } catch (err) {
    await store.incrKey(key, -1);
    throw new JSearchError(`Could not reach JSearch: ${(err as Error).message}`, 0, false);
  }

  const text = await res.text();
  let json: { status?: string; data?: RawJob[]; message?: string; error?: { message?: string } } = {};
  try {
    json = JSON.parse(text);
  } catch {
    /* non-JSON body */
  }
  if (res.status === 429) {
    throw new JSearchError("JSearch quota exceeded (429). The free plan allows 200 requests a month — try again after it resets, or check your RapidAPI plan.", 429, true);
  }
  if (res.status === 401 || res.status === 403) {
    const m = json.message ?? json.error?.message ?? "";
    throw new JSearchError(
      `JSearch refused the request (${res.status})${m ? `: ${m}` : ""}. Check JSEARCH_API_KEY and that you are subscribed to JSearch on RapidAPI (the free Basic plan is enough).`,
      res.status,
      true,
    );
  }
  if (!res.ok) throw new JSearchError(`JSearch error ${res.status}${json.message ? `: ${json.message}` : ""}`, res.status, false);
  return Array.isArray(json.data) ? json.data : [];
}
