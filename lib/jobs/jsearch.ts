import "server-only";
import { limitFor } from "@/lib/limits";
import { currentMonthKey } from "@/lib/config";
import { getStore } from "@/lib/storage";
import type { RawJob } from "./filter";
import { JSEARCH_EMPLOYMENT_TYPES, type JSearchEmploymentType } from "./jsearch-types";
import { JSEARCH_MONTHLY_FREE, type DatePosted } from "./types";

// JSearch (OpenWeb Ninja) on RapidAPI. The key stays on the server: it is read from env here and
// sent only to jsearch.p.rapidapi.com — never logged, never returned to the browser.

const HOST = "jsearch.p.rapidapi.com";
/** JSearch v5 Job Search endpoint. Change here if RapidAPI moves it again. */
export const JSEARCH_PATH = "/search-v2";
export const JSEARCH_ORIGIN = `https://${HOST}`;
export const JSEARCH_ENDPOINT = `${JSEARCH_ORIGIN}${JSEARCH_PATH}`;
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
    return (process.env.JSEARCH_BASE_URL?.trim() || JSEARCH_ORIGIN).replace(/\/$/, "");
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
  /** false = no counter stored yet this month (shown as "0 used this month"). */
  tracked: boolean;
  configured: boolean;
}

export async function jsearchUsage(): Promise<JSearchUsage> {
  const month = currentMonthKey();
  const raw = await getStore().getJson<number>(jsearchUsageKey(month));
  const used = Number(raw ?? 0);
  const limit = await limitFor("jsearch");
  return {
    month,
    used,
    limit,
    left: Math.max(0, limit - used),
    tracked: raw !== null,
    configured: jsearchConfig.configured,
  };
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

/** The exact request URL — same parameters and encoding as the RapidAPI playground (v5, /search-v2). */
export function buildJSearchUrl(p: JSearchParams, base = jsearchConfig.baseUrl): URL {
  const params: [string, string][] = [
    ["query", p.query],
    ["num_pages", "1"],
    ["country", "my"],
    ["date_posted", p.datePosted],
  ];
  const types = (p.employmentTypes ?? [])
    .map((t) => t.trim().toUpperCase())
    .filter((t): t is JSearchEmploymentType => (JSEARCH_EMPLOYMENT_TYPES as readonly string[]).includes(t));
  if (types.length) params.push(["employment_types", [...new Set(types)].join(",")]);
  if (p.remote) params.push(["work_from_home", "true"]);
  const url = new URL(`${base}${JSEARCH_PATH}`);
  // encodeURIComponent → spaces as %20, exactly like the RapidAPI playground
  url.search = params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  return url;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => Boolean(v) && typeof v === "object" && !Array.isArray(v);
/** Read a value by dotted path ("employer.name"). */
function at(o: Obj, path: string): unknown {
  let cur: unknown = o;
  for (const k of path.split(".")) {
    if (!isObj(cur)) return undefined;
    cur = cur[k];
  }
  return cur;
}
/** First of several possible field names that has a value (v5 names first-tried as the documented ones). */
function pick(o: Obj, paths: string[]): unknown {
  for (const p of paths) {
    const v = at(o, p);
    if (v !== undefined && v !== null && v !== "") return v;
  }
  return undefined;
}
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : undefined);
const strOrNull = (v: unknown) => str(v) ?? null;
const num = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v)
    ? v
    : typeof v === "string" && v.trim() && Number.isFinite(Number(v.replace(/[,\s]/g, "")))
      ? Number(v.replace(/[,\s]/g, ""))
      : null;
const bool = (v: unknown) => (typeof v === "boolean" ? v : v === "true" ? true : v === "false" ? false : null);

/** Posted date as an ISO string, from an ISO/date string or a Unix timestamp (s or ms). */
function postedIso(o: Obj): string | null {
  const v = pick(o, [
    "job_posted_at_datetime_utc",
    "posted_at_datetime_utc",
    "job_posted_at_datetime",
    "date_posted",
    "posted_at",
    "job_posted_at_timestamp",
    "posted_at_timestamp",
  ]);
  if (typeof v === "number" && Number.isFinite(v)) return new Date(v < 1e12 ? v * 1000 : v).toISOString();
  if (typeof v === "string" && !Number.isNaN(Date.parse(v))) return new Date(v).toISOString();
  return null;
}

/** The fields we read, with the names JSearch has used for each (v5 /search-v2 and the older /search). Missing → empty. */
const FIELD_ALIASES = {
  job_id: ["job_id", "id", "jobId"],
  job_title: ["job_title", "title", "jobTitle"],
  employer_name: ["employer_name", "company_name", "employer.name", "company.name", "employer"],
  employer_website: ["employer_website", "company_website", "employer.website", "company.website"],
  job_city: ["job_city", "city", "location.city"],
  job_state: ["job_state", "state", "location.state"],
  job_country: ["job_country", "country", "location.country"],
  job_location: ["job_location", "location", "location.name"],
  job_is_remote: ["job_is_remote", "is_remote", "remote", "work_from_home"],
  job_employment_type: ["job_employment_type", "employment_type"],
  job_employment_types: ["job_employment_types", "employment_types"],
  job_min_salary: ["job_min_salary", "min_salary", "salary.min", "salary_min"],
  job_max_salary: ["job_max_salary", "max_salary", "salary.max", "salary_max"],
  job_salary_period: ["job_salary_period", "salary_period", "salary.period"],
  job_salary_currency: ["job_salary_currency", "salary_currency", "salary.currency"],
  job_salary_string: ["job_salary_string", "salary_string", "job_salary", "salary.text"],
  job_apply_link: ["job_apply_link", "apply_link", "job_google_link", "url"],
  job_publisher: ["job_publisher", "publisher", "source"],
  job_description: ["job_description", "description"],
} as const;

/** Map one item of json.data to the fields we use. Never throws; anything not found stays empty. */
export function mapJSearchJob(item: unknown): RawJob | null {
  if (!isObj(item)) return null;
  const j = item;
  const g = (k: keyof typeof FIELD_ALIASES) => pick(j, [...FIELD_ALIASES[k]]);
  // apply_options is an array; its first entry is the fallback for the apply link and publisher
  const apply = Array.isArray(j.apply_options) && isObj(j.apply_options[0]) ? (j.apply_options[0] as Obj) : undefined;
  const loc = g("job_location");
  const types = g("job_employment_types");
  return {
    job_id: str(g("job_id")),
    job_title: str(g("job_title")),
    employer_name: str(g("employer_name")),
    employer_website: strOrNull(g("employer_website")),
    job_city: strOrNull(g("job_city")),
    job_state: strOrNull(g("job_state")),
    job_country: strOrNull(g("job_country")),
    job_location: typeof loc === "string" ? loc : null,
    job_is_remote: bool(g("job_is_remote")),
    job_posted_at_datetime_utc: postedIso(j),
    job_employment_type: strOrNull(g("job_employment_type")) ?? (Array.isArray(types) && typeof types[0] === "string" ? types[0] : null),
    job_employment_types: Array.isArray(types)
      ? types.filter((x): x is string => typeof x === "string")
      : typeof types === "string"
        ? types.split(",").map((t) => t.trim())
        : null,
    job_min_salary: num(g("job_min_salary")),
    job_max_salary: num(g("job_max_salary")),
    job_salary_period: strOrNull(g("job_salary_period")),
    job_salary_currency: strOrNull(g("job_salary_currency")),
    job_salary_string: typeof g("job_salary_string") === "string" ? (g("job_salary_string") as string) : null,
    job_apply_link: str(g("job_apply_link")) ?? str(apply?.apply_link),
    job_publisher: str(g("job_publisher")) ?? str(apply?.publisher),
    job_description: str(g("job_description")),
  };
}

/** Jobs array: json.data (v5), or json.data.jobs if it ever nests. */
function jobsArray(obj: Obj): unknown[] | null {
  if (Array.isArray(obj.data)) return obj.data;
  if (isObj(obj.data) && Array.isArray(obj.data.jobs)) return obj.data.jobs;
  return null;
}

export type JSearchParsed = { ok: true; jobs: RawJob[] } | { ok: false; error: string };

/** Turn a saved response into jobs, or an error. A non-200 status, status ≠ "OK" or a missing data array is an error — never "0 jobs". */
export function parseJSearchResponse(httpStatus: number, body: unknown): JSearchParsed {
  const obj = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  const msg = obj
    ? (str(obj.message) ?? str((obj.error as Record<string, unknown> | undefined)?.message) ?? (typeof obj.error === "string" ? obj.error : undefined))
    : typeof body === "string"
      ? body.slice(0, 160)
      : undefined;
  if (httpStatus !== 200)
    return {
      ok: false,
      error: `JSearch HTTP ${httpStatus}${msg ? `: ${msg}` : ""}`,
    };
  if (!obj)
    return {
      ok: false,
      error: "JSearch returned a response that is not a JSON object",
    };
  if (obj.status !== "OK")
    return {
      ok: false,
      error: `JSearch status ${JSON.stringify(obj.status ?? null)}${msg ? `: ${msg}` : ""}`,
    };
  const arr = jobsArray(obj);
  if (!arr)
    return {
      ok: false,
      error: `JSearch response has no data array (keys: ${Object.keys(obj).join(", ") || "none"})`,
    };
  return {
    ok: true,
    jobs: arr.map(mapJSearchJob).filter((j): j is RawJob => j !== null),
  };
}

/** Diagnostics for the debug button — shapes only, never the key or headers. */
export function describeJSearchResponse(httpStatus: number, body: unknown) {
  const obj = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  const data = obj ? jobsArray(obj) : null;
  const first = data?.[0];
  const mapped = first ? mapJSearchJob(first) : null;
  return {
    httpStatus,
    topLevelKeys: obj ? Object.keys(obj) : [],
    status: obj ? (obj.status ?? null) : null,
    dataLength: data ? data.length : null,
    firstJobKeys: first && typeof first === "object" ? Object.keys(first as object) : [],
    /** Which of our fields the first job filled (true) or left empty (false). */
    mappedFields: mapped
      ? Object.fromEntries(Object.entries(mapped).map(([k, v]) => [k, v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && !v.length)]))
      : null,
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
  const limit = await limitFor("jsearch");
  const total = await store.incrKey(key, 1, MONTH_TTL_S);
  if (total > limit) {
    await store.incrKey(key, -1);
    throw new JSearchError(`JSearch monthly limit reached (${limit} requests). It resets on the 1st — raise it in Settings if you have quota left.`, 429, true);
  }

  let res: Response;
  try {
    res = await fetch(buildJSearchUrl(opts), {
      headers: {
        "x-rapidapi-key": jsearchConfig.apiKey,
        "x-rapidapi-host": HOST,
      },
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
    throw new JSearchError(
      "JSearch quota exceeded (429). The free plan allows 200 requests a month — try again after it resets, or check your RapidAPI plan.",
      429,
      true,
    );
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
