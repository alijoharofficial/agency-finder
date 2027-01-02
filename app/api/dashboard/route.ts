import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import type { DashboardResponse, UsageBar } from "@/lib/api-types";
import { config, currentMonthKey } from "@/lib/config";
import { listExports } from "@/lib/exports-log";
import { jsearchUsage } from "@/lib/jobs/jsearch";
import { getProfile, listJobRuns } from "@/lib/jobs/store";
import { getLimits, googleUsage, usageLevel } from "@/lib/limits";
import { getNextSteps } from "@/lib/next-steps";
import { listPropertyRuns } from "@/lib/property/store";
import { getStore } from "@/lib/storage";

const TOOL_LABEL = { agencies: "Agency Finder", jobs: "Job Finder", property: "Property Agent Finder", test: "Test connection", earlier: "Before per-tool counting" } as const;

/** Each part is loaded on its own, so one failure shows "Could not load" there instead of breaking the page. */
async function safe<T>(label: string, errors: string[], fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (e) {
    console.error(`[dashboard] ${label} failed:`, (e as Error).message);
    errors.push(label);
    return null;
  }
}

/** Home dashboard: all three tools' stats, free-tier counters (as stored in Upstash) and recent exports. */
export const GET = handle(async () => {
  const store = getStore();
  const month = currentMonthKey();
  const errors: string[] = [];
  const [profile, runs, jobRuns, propRuns, exportsList, js, google, limits, hunterUsed, snovUsed, serperUsed, nextSteps] = await Promise.all([
    safe("Job Finder profile", errors, getProfile),
    safe("Agency Finder runs", errors, () => store.listRuns(200)),
    safe("Job Finder runs", errors, listJobRuns),
    safe("Property Agent Finder runs", errors, listPropertyRuns),
    safe("Recent exports", errors, () => listExports(5)),
    safe("JSearch usage", errors, jsearchUsage),
    safe("Google usage", errors, googleUsage),
    safe("Limits", errors, getLimits),
    safe("Hunter usage", errors, async () => Number((await store.getJson<number>(`credits:hunter:${month}`)) ?? 0)),
    safe("Snov.io usage", errors, async () => Number((await store.getJson<number>(`credits:snov:${month}`)) ?? 0)),
    safe("Serper usage", errors, async () => Number((await store.getJson<number>(`credits:serper:${month}`)) ?? 0)),
    safe("Next steps", errors, getNextSteps),
  ]);

  const agencyRuns = runs ?? [];
  const done = agencyRuns.filter((r) => r.counts.kept > 0 || r.status === "done");
  const agencies = {
    saved: agencyRuns.reduce((n, r) => n + r.counts.kept, 0),
    withEmail: agencyRuns.reduce((n, r) => n + r.counts.withEmail, 0),
    decisionMakers: agencyRuns.reduce((n, r) => n + (r.counts.decisionMakers ?? (r.job?.kind === "enrich" ? r.job.stats.decisionMakers : 0)), 0),
    runs: agencyRuns.length,
    lastRunAt: done[0]?.createdAt ?? agencyRuns[0]?.createdAt ?? null,
  };

  const jr = jobRuns ?? [];
  // The Job Finder card and the JSearch bar read the same counter.
  const jsearchState: UsageBar["state"] = js ? "ok" : "error";
  const jobs = {
    companies: jr.reduce((n, r) => n + r.companies, 0),
    jobA: jr.reduce((n, r) => n + (r.tiers["Job A"] ?? 0), 0),
    jobB: jr.reduce((n, r) => n + (r.tiers["Job B"] ?? 0), 0),
    runs: jr.length,
    lastRunAt: jr[0]?.createdAt ?? null,
    jsearchUsed: js?.used ?? 0,
    jsearchLimit: js?.limit ?? limits?.jsearch ?? 0,
    jsearchState,
  };

  const property = await propertyStats(propRuns, errors);

  const bar = (b: Omit<UsageBar, "pct" | "level">): UsageBar => ({
    ...b,
    pct: b.state !== "ok" || !b.limit ? 0 : Math.min(100, (100 * b.used) / b.limit),
    level: b.state === "ok" ? usageLevel(b.used, b.limit) : "ok",
  });
  const lim = (k: "google" | "jsearch" | "hunter" | "snov" | "serper") => limits?.[k] ?? 0;
  const usage: UsageBar[] = [
    bar({
      service: "Google Places",
      state: google ? "ok" : "error",
      used: google?.used ?? 0,
      limit: google?.limit ?? lim("google"),
      unit: "requests",
      note: google ? `${google.today ?? 0} today (Malaysia time) · every request counted, including extra result pages` : undefined,
      breakdown: google?.breakdown.map((b) => ({ label: `${TOOL_LABEL[b.tool]} · ${b.type === "details" ? "Place details" : "Text search"}`, used: b.used })),
    }),
    bar({ service: "JSearch", state: js ? "ok" : "error", used: js?.used ?? 0, limit: js?.limit ?? lim("jsearch"), unit: "requests", note: js && !js.configured ? "JSEARCH_API_KEY not set — Job Finder uses demo data" : undefined }),
    bar({ service: "Hunter", state: hunterUsed === null ? "error" : "ok", used: hunterUsed ?? 0, limit: lim("hunter"), unit: "searches" }),
    bar({ service: "Snov.io", state: snovUsed === null ? "error" : "ok", used: snovUsed ?? 0, limit: lim("snov"), unit: "credits" }),
    bar({ service: "Serper", state: serperUsed === null ? "error" : "ok", used: serperUsed ?? 0, limit: lim("serper"), unit: "searches" }),
  ];

  const body: DashboardResponse = {
    ok: true,
    name: profile?.name ?? "",
    nextSteps: nextSteps ?? { agencies: [], jobs: [], property: [] },
    demo: { places: config.demoMode, jsearch: js ? !js.configured : false },
    agencies,
    jobs,
    property,
    usage,
    exports: exportsList ?? [],
    errors,
  };
  return NextResponse.json(body);
});

async function propertyStats(runs: Awaited<ReturnType<typeof listPropertyRuns>> | null, errors: string[]): Promise<DashboardResponse["property"]> {
  const empty = { saved: 0, withEmail: 0, ready: 0, runs: runs?.length ?? 0, lastRunAt: runs?.[0]?.createdAt ?? null };
  if (!runs?.length) return empty;
  const r = await safe("Property agents", errors, async () => {
    const { getAgentRows } = await import("@/lib/property/rows");
    const { buildDncIndex } = await import("@/lib/dnc");
    // Every saved agent has a checked email (agents without one are never saved or shown).
    const rows = await getAgentRows(buildDncIndex([]));
    return { saved: rows.length, withEmail: rows.length, ready: rows.filter((a) => a.status === "Ready").length };
  });
  return { ...empty, ...(r ?? {}) };
}
