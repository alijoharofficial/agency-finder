import { NextResponse } from "next/server";
import { handle, jsonError } from "@/lib/api";
import { TEST_INFO, TEST_SERVICES, type TestResult, type TestService } from "@/lib/connection-tests";
import { config } from "@/lib/config";
import { markUnavailable, providerConfigured, refundCredits, reserveCredits } from "@/lib/enrich/ledger";
import { ProviderError } from "@/lib/enrich/providers/common";
import { hunterAccount } from "@/lib/enrich/providers/hunter";
import { serperRaw } from "@/lib/enrich/providers/serper";
import { snovBalance } from "@/lib/enrich/providers/snov";
import { runJSearchDebugTest } from "@/lib/jobs/debug";
import { jsearchConfig } from "@/lib/jobs/jsearch";
import { GoogleCapError, refundGoogle, reserveGoogle } from "@/lib/limits";
import { explainPlacesError, placesErrorInfo } from "@/lib/places/errors";
import { PlacesApiError, searchText } from "@/lib/places/google";
import { RunError } from "@/lib/pipeline/errors";
import { getStore } from "@/lib/storage";

export const maxDuration = 60;

type Ctx = RouteContext<"/api/settings/test/[service]">;

async function service(ctx: Ctx): Promise<TestService | null> {
  const { service } = await ctx.params;
  return (TEST_SERVICES as readonly string[]).includes(service) ? (service as TestService) : null;
}

/** What the test costs (no request made). */
export const GET = handle(async (_req: Request, ctx: Ctx) => {
  const s = await service(ctx);
  if (!s) return jsonError(404, "Unknown service");
  return NextResponse.json({ ok: true, service: s, ...TEST_INFO[s] });
});

/** Run the test. The client shows the cost first and sends confirmed: true. */
export const POST = handle(async (req: Request, ctx: Ctx) => {
  const s = await service(ctx);
  if (!s) return jsonError(404, "Unknown service");
  const body = (await req.json().catch(() => ({}))) as { confirmed?: boolean };
  if (!TEST_INFO[s].free && body.confirmed !== true) return jsonError(400, "Confirm the cost first.");
  const r = await run(s);
  return NextResponse.json({ ...r, service: s });
});

async function run(s: TestService): Promise<Omit<TestResult, "service">> {
  if (s === "google") {
    if (config.demoMode) return { ok: false, kind: "no_key", ...split(placesErrorInfo("no_key")), used: "Nothing (no key)" };
    let reserved = false;
    try {
      const res = await searchText({
        keyword: "real estate agent in Mesa, AZ",
        regionCode: "US",
        pageSize: 1,
        fieldMask: "places.id",
        maxRetries: 0,
        beforeRequest: async () => {
          await reserveGoogle("test", "search");
          reserved = true;
        },
        afterFailure: async () => {
          if (reserved) await refundGoogle("test", "search");
          reserved = false;
        },
      });
      return {
        ok: true,
        title: "Google Places works",
        detail: res.places.length ? "Places API (New) answered with a result." : "Places API (New) answered (no result for the test query — the key and billing are fine).",
        used: "1 Google request",
      };
    } catch (e) {
      if (e instanceof GoogleCapError) return { ok: false, kind: "limit", title: "Monthly limit reached", detail: e.message, used: "Nothing" };
      const err = e instanceof PlacesApiError ? e : new PlacesApiError((e as Error).message, 0, true, "network");
      return { ok: false, kind: err.kind, ...split(explainPlacesError(err)), used: err.status === 0 || err.kind === "no_key" ? "Nothing" : "Nothing (failed requests are not counted)" };
    }
  }
  if (s === "upstash") {
    const store = getStore();
    if (store.kind !== "redis") return { ok: false, kind: "no_store", title: "Upstash is not connected", detail: "Data is kept in memory and lost on restart. Connect Upstash Redis in Vercel → Storage (it adds KV_REST_API_URL and KV_REST_API_TOKEN).", used: "Nothing" };
    try {
      const pong = await store.ping();
      await store.setJson("health:test", Date.now(), 300);
      const back = await store.getJson<number>("health:test");
      return pong && back ? { ok: true, title: "Upstash works", detail: "Ping, write and read all succeeded.", used: "Free" } : { ok: false, kind: "error", title: "Upstash answered but the read failed", detail: "Check the Upstash database in Vercel → Storage.", used: "Free" };
    } catch (e) {
      return { ok: false, kind: "network", title: "Could not reach Upstash", detail: `${(e as Error).message}. Check the Upstash database status and the KV_REST_API_* variables.`, used: "Nothing" };
    }
  }
  if (s === "jsearch") {
    if (!jsearchConfig.configured) return { ok: false, kind: "no_key", title: "No JSearch key", detail: "Add JSEARCH_API_KEY in Vercel → Environment Variables and redeploy. Job Finder uses demo data until then.", used: "Nothing" };
    try {
      const r = await runJSearchDebugTest();
      return { ok: r.ok, kind: r.ok ? undefined : jsearchKind(r.error ?? ""), title: r.ok ? "JSearch works" : "JSearch request failed", detail: r.ok ? r.message : jsearchFix(r.error ?? r.message), used: "1 JSearch request" };
    } catch (e) {
      const msg = (e as Error).message;
      return { ok: false, kind: jsearchKind(msg), title: "JSearch test not run", detail: jsearchFix(msg), used: e instanceof RunError ? "Nothing" : "Up to 1 JSearch request" };
    }
  }
  // Hunter / Snov.io / Serper
  if (!providerConfigured(s)) {
    const env = s === "hunter" ? "HUNTER_API_KEY" : s === "snov" ? "SNOV_CLIENT_ID and SNOV_CLIENT_SECRET" : "SERPER_API_KEY";
    return { ok: false, kind: "no_key", title: `${TEST_INFO[s].name} is not connected`, detail: `Add ${env} in Vercel → Environment Variables and redeploy.`, used: "Nothing" };
  }
  try {
    let message: string;
    if (s === "hunter") message = await hunterAccount();
    else if (s === "snov") message = await snovBalance();
    else {
      if (!(await reserveCredits("serper", 1))) return { ok: false, kind: "quota", title: "Serper monthly limit reached", detail: "Raise the Serper limit in Settings or wait for the 1st.", used: "Nothing" };
      try {
        await serperRaw("real estate agent mesa az", 1);
      } catch (e) {
        await refundCredits("serper", 1);
        throw e;
      }
      message = "Serper key works.";
    }
    return { ok: true, title: `${TEST_INFO[s].name} works`, detail: message, used: s === "serper" ? "1 Serper search" : "Free" };
  } catch (err) {
    const msg = (err as Error).message;
    if (err instanceof ProviderError && err.fatal) await markUnavailable(s, msg);
    const status = err instanceof ProviderError ? err.status : 0;
    const kind = status === 401 || status === 403 ? "invalid_key" : status === 402 || status === 429 || /quota|limit|credit/i.test(msg) ? "quota" : status === 0 ? "network" : "error";
    const fix =
      kind === "invalid_key" ? "The key was refused — copy it again from the provider's dashboard and update it in Vercel." : kind === "quota" ? "The free allowance is used up — wait for the monthly reset." : kind === "network" ? "The provider could not be reached — try again in a minute." : "Try again; if it keeps failing, check the provider's dashboard.";
    return { ok: false, kind, title: `${TEST_INFO[s].name} failed`, detail: `${msg}. ${fix}`, used: "Nothing" };
  }
}

function split(i: { title: string; fix: string }) {
  return { title: i.title, detail: i.fix };
}

function jsearchKind(msg: string): string {
  return /\b(401|403)\b|not subscribed|invalid api key/i.test(msg) ? "invalid_key" : /\b429\b|quota|limit/i.test(msg) ? "quota" : /network|fetch failed|timeout/i.test(msg) ? "network" : "error";
}

function jsearchFix(msg: string): string {
  const k = jsearchKind(msg);
  if (k === "invalid_key") return `${msg}. RapidAPI refused the key — check JSEARCH_API_KEY and that you are subscribed to JSearch (Basic, free) on RapidAPI.`;
  if (k === "quota") return `${msg}. The monthly JSearch allowance is used up — wait for the 1st or raise the limit in Settings if RapidAPI still allows it.`;
  if (k === "network") return `${msg}. RapidAPI could not be reached — try again in a minute.`;
  return msg;
}
