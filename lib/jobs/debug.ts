import "server-only";
import { RunError } from "@/lib/pipeline/errors";
import { buildJSearchUrl, describeJSearchResponse, JSEARCH_ENDPOINT, JSEARCH_ORIGIN, jsearchConfig, jsearchUsage } from "./jsearch";
import { createJobRun, getSavedRaw, stepJobRun } from "./pipeline";

/** Exactly the RapidAPI playground request. */
export const DEBUG_KEYWORD = "digital marketing executive";
export const DEBUG_DATE_POSTED = "month" as const;

export interface JSearchDebugResult {
  ok: boolean;
  message: string;
  /** Endpoint and query parameters sent (no key, no headers). */
  endpoint: string;
  url: string;
  params: Record<string, string>;
  diagnostics: ReturnType<typeof describeJSearchResponse> | null;
  error?: string;
  runId?: string;
  result?: { jobsReturned: number; kept: number; filteredOut: number; companies: number };
  usage: { used: number; limit: number; left: number };
}

/**
 * One real JSearch request (the playground one) saved as a normal one-search run, so it can be
 * opened and re-processed like any other. Uses exactly 1 request.
 */
export async function runJSearchDebugTest(): Promise<JSearchDebugResult> {
  if (!jsearchConfig.configured) throw new RunError("JSEARCH_API_KEY is not set, so there is nothing to test (Job Finder is using demo data).", 400);
  const before = await jsearchUsage();
  if (before.left < 1) throw new RunError(`No JSearch requests left in ${before.month} (${before.used} of ${before.limit} used).`, 409);

  const run = await createJobRun({ keywords: [DEBUG_KEYWORD], remoteQueries: [], datePosted: DEBUG_DATE_POSTED, debug: true });
  const query = run.queries[0];
  const url = buildJSearchUrl({ query: query.q, datePosted: DEBUG_DATE_POSTED, remote: false }, JSEARCH_ORIGIN);
  const params = Object.fromEntries(url.searchParams.entries());

  const done = await stepJobRun(run.id); // the one request
  const saved = await getSavedRaw(run.id, 0);
  const diagnostics = saved ? describeJSearchResponse(saved.httpStatus, saved.body) : null;
  const error = done.errors?.[0]?.message;
  const after = await jsearchUsage();
  const result = { jobsReturned: done.rawCount, kept: done.postings.length, filteredOut: done.filtered.length, companies: done.companies.length };
  return {
    ok: !error,
    message: error
      ? `JSearch request failed: ${error}`
      : `JSearch works — HTTP ${diagnostics?.httpStatus}, ${diagnostics?.dataLength ?? 0} jobs returned, ${result.kept} kept (1 request used).`,
    endpoint: JSEARCH_ENDPOINT,
    url: url.toString(),
    params,
    diagnostics,
    error,
    runId: run.id,
    result,
    usage: { used: after.used, limit: after.limit, left: after.left },
  };
}
