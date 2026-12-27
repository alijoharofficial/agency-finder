import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import type { DashboardResponse, UsageBar } from "@/lib/api-types";
import { config, currentMonthKey } from "@/lib/config";
import { providerLimit } from "@/lib/enrich/ledger";
import { listExports } from "@/lib/exports-log";
import { jsearchUsage } from "@/lib/jobs/jsearch";
import { getProfile, listJobRuns } from "@/lib/jobs/store";
import { googleDayKey } from "@/lib/pipeline/run";
import { getStore } from "@/lib/storage";

/** Home dashboard: both tools' stats, free-tier counters (as stored in Upstash) and recent exports. */
export const GET = handle(async () => {
  const store = getStore();
  const month = currentMonthKey();
  const [profile, runs, jobRuns, exportsList, js, googleMonth, googleDay, hunterUsed, snovUsed] = await Promise.all([
    getProfile(),
    store.listRuns(200),
    listJobRuns(),
    listExports(5),
    jsearchUsage(),
    store.getUsage(month),
    store.getJson<number>(googleDayKey()),
    store.getJson<number>(`credits:hunter:${month}`),
    store.getJson<number>(`credits:snov:${month}`),
  ]);

  const done = runs.filter((r) => r.counts.kept > 0 || r.status === "done");
  const agencies = {
    saved: runs.reduce((n, r) => n + r.counts.kept, 0),
    withEmail: runs.reduce((n, r) => n + r.counts.withEmail, 0),
    decisionMakers: runs.reduce((n, r) => n + (r.counts.decisionMakers ?? (r.job?.kind === "enrich" ? r.job.stats.decisionMakers : 0)), 0),
    runs: runs.length,
    lastRunAt: done[0]?.createdAt ?? runs[0]?.createdAt ?? null,
  };

  const jobs = {
    companies: jobRuns.reduce((n, r) => n + r.companies, 0),
    jobA: jobRuns.reduce((n, r) => n + (r.tiers["Job A"] ?? 0), 0),
    jobB: jobRuns.reduce((n, r) => n + (r.tiers["Job B"] ?? 0), 0),
    runs: jobRuns.length,
    lastRunAt: jobRuns[0]?.createdAt ?? null,
    jsearchUsed: js.used,
    jsearchLimit: js.limit,
  };

  const bar = (b: Omit<UsageBar, "pct">): UsageBar => ({ ...b, pct: b.used === null || !b.limit ? 0 : Math.min(100, (100 * b.used) / b.limit) });
  const usage: UsageBar[] = [
    bar({
      service: "Google Places",
      used: googleMonth || googleDay !== null ? googleMonth : null,
      limit: config.maxRequestsPerMonth,
      unit: "requests this month",
      note:
        googleDay !== null
          ? `${googleDay} today (Malaysia time) · daily quota is set in Google Cloud`
          : "Daily quota is set in Google Cloud; today's count starts with the next search",
    }),
    bar({ service: "Hunter", used: hunterUsed, limit: providerLimit("hunter"), unit: "searches this month" }),
    bar({ service: "Snov.io", used: snovUsed, limit: providerLimit("snov"), unit: "credits this month" }),
    bar({ service: "JSearch", used: js.tracked ? js.used : null, limit: js.limit, unit: "requests this month", note: js.configured ? undefined : "JSEARCH_API_KEY not set — Job Finder uses demo data" }),
  ];

  const body: DashboardResponse = {
    ok: true,
    name: profile.name,
    nextSteps: profile.nextSteps,
    demo: { places: config.demoMode, jsearch: !js.configured },
    agencies,
    jobs,
    usage,
    exports: exportsList,
  };
  return NextResponse.json(body);
});
