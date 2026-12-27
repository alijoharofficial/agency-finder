import "server-only";
import { currentMonthKey } from "@/lib/config";
import { getStore } from "@/lib/storage";
import type { RawJob } from "./filter";
import { JSEARCH_EMPLOYMENT_TYPES, type JSearchEmploymentType } from "./jsearch-types";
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


export interface JSearchParams {
  query: string;
  datePosted: DatePosted;
  /** true only for the remote searches → work_from_home=true. */
  remote: boolean;
  /** Sent only when at least one is chosen. */
  employmentTypes?: string[];
}

/** The exact request URL — same parameters as the RapidAPI playground. */
export function buildJSearchUrl(p: JSearchParams, base = jsearchConfig.baseUrl): URL {
  const url = new URL(`${base}/search`);
  url.searchParams.set("query", p.query);
  url.searchParams.set("page", "1");
  url.searchParams.set("num_pages", "1");
  url.searchParams.set("country", "my");
  url.searchParams.set("date_posted", p.datePosted);
  url.searchParams.set("language", "en");
  const types = (p.employmentTypes ?? []).map((t) => t.trim().toUpperCase()).filter((t): t is JSearchEmploymentType => (JSEARCH_EMPLOYMENT_TYPES as readonly string[]).includes(t));
  if (types.length) url.searchParams.set("employment_types", [...new Set(types)].join(","));
  if (p.remote) url.searchParams.set("work_from_home", "true");
  return url;
}

const str = (v: unknown) => (typeof v === "string" ? v : undefined);
const strOrNull = (v: unknown) => (typeof v === "string" ? v : v === null ? null : undefined);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);

/** Map one item of json.data to the fields we use. */
export function mapJSearchJob(item: unknown): RawJob | null {
  if (!item || typeof item !== "object") return null;
  const j = item as Record<string, unknown>;
  return {
    job_id: str(j.job_id),
    job_title: str(j.job_title),
    employer_name: str(j.employer_name),
    employer_website: strOrNull(j.employer_website),
    job_city: strOrNull(j.job_city),
    job_state: strOrNull(j.job_state),
    job_country: strOrNull(j.job_country),
    job_location: strOrNull(j.job_location),
    job_is_remote: typeof j.job_is_remote === "boolean" ? j.job_is_remote : null,
    job_posted_at_datetime_utc: strOrNull(j.job_posted_at_datetime_utc),
    job_employment_type: strOrNull(j.job_employment_type),
    job_employment_types: Array.isArray(j.job_employment_types) ? j.job_employment_types.filter((x): x is string => typeof x === "string") : null,
    job_min_salary: num(j.job_min_salary),
    job_max_salary: num(j.job_max_salary),
    job_salary_period: strOrNull(j.job_salary_period),
    job_salary_currency: strOrNull(j.job_salary_currency),
    job_apply_link: str(j.job_apply_link),
    job_publisher: str(j.job_publisher),
    job_description: str(j.job_description),
  };
}

export type JSearchParsed = { ok: true; jobs: RawJob[] } | { ok: false; error: string };

/** Turn a saved response into jobs, or an error. A non-200 status, status ≠ "OK" or a missing data array is an error — never "0 jobs". */
export function parseJSearchResponse(httpStatus: number, body: unknown): JSearchParsed {
  const obj = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  const msg = obj ? str(obj.message) ?? str((obj.error as Record<string, unknown> | undefined)?.message) ?? (typeof obj.error === "string" ? obj.error : undefined) : typeof body === "string" ? body.slice(0, 160) : undefined;
  if (httpStatus !== 200) return { ok: false, error: `JSearch HTTP ${httpStatus}${msg ? `: ${msg}` : ""}` };
  if (!obj) return { ok: false, error: "JSearch returned a response that is not a JSON object" };
  if (obj.status !== "OK") return { ok: false, error: `JSearch status ${JSON.stringify(obj.status ?? null)}${msg ? `: ${msg}` : ""}` };
  if (!Array.isArray(obj.data)) return { ok: false, error: `JSearch response has no data array (keys: ${Object.keys(obj).join(", ") || "none"})` };
  return { ok: true, jobs: obj.data.map(mapJSearchJob).filter((j): j is RawJob => j !== null) };
}

/** Diagnostics for the debug button — shapes only, never the key or headers. */
export function describeJSearchResponse(httpStatus: number, body: unknown) {
  const obj = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  const data = obj && Array.isArray(obj.data) ? obj.data : null;
  const first = data?.[0];
  return {
    httpStatus,
    topLevelKeys: obj ? Object.keys(obj) : [],
    status: obj ? (obj.status ?? null) : null,
    dataLength: data ? data.length : null,
    firstJobKeys: first && typeof first === "object" ? Object.keys(first as object) : [],
    bodyType: obj ? "object" : Array.isArray(body) ? "array" : typeof body,
  };
}

export interface JSearchRawResponse {
  httpStatus: number;
  /** Parsed JSON, or the text (first 2,000 chars) when the body wasn't JSON. */
  body: unknown;
}

/**
 * One JSearch request (always page=1, num_pages=1). Counted in the monthly ledger before it is sent;
 * refused when the monthly limit is reached. Only a request that never reached RapidAPI (network
 * error) is given back. Returns the raw status and body; 429 / 401 / 403 throw (they stop the run).
 */
export async function jsearchSearch(opts: JSearchParams): Promise<JSearchRawResponse> {
  const store = getStore();
  const key = jsearchUsageKey();
  const total = await store.incrKey(key, 1, MONTH_TTL_S);
  if (total > jsearchConfig.monthlyLimit) {
    await store.incrKey(key, -1);
    throw new JSearchError(`JSearch monthly limit reached (${jsearchConfig.monthlyLimit} requests). It resets on the 1st.`, 429, true);
  }

  let res: Response;
  try {
    res = await fetch(buildJSearchUrl(opts), {
      headers: { "x-rapidapi-key": jsearchConfig.apiKey, "x-rapidapi-host": HOST },
      signal: AbortSignal.timeout(25_000),
      cache: "no-store",
    });
  } catch (err) {
    await store.incrKey(key, -1);
    throw new JSearchError(`Could not reach JSearch: ${(err as Error).message}`, 0, false);
  }

  const text = await res.text();
  let body: unknown = text.slice(0, 2000);
  try {
    body = JSON.parse(text);
  } catch {
    /* keep the text */
  }
  if (res.status === 429) {
    throw new JSearchError("JSearch quota exceeded (429). The free plan allows 200 requests a month — try again after it resets, or check your RapidAPI plan.", 429, true);
  }
  if (res.status === 401 || res.status === 403) {
    const parsed = parseJSearchResponse(res.status, body);
    const m = parsed.ok ? "" : parsed.error.replace(/^JSearch HTTP \d+:?\s*/, "");
    throw new JSearchError(
      `JSearch refused the request (${res.status})${m ? `: ${m}` : ""}. Check JSEARCH_API_KEY and that you are subscribed to JSearch on RapidAPI (the free Basic plan is enough).`,
      res.status,
      true,
    );
  }
  return { httpStatus: res.status, body };
}
