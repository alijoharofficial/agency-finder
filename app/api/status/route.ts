import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import type { StatusResponse } from "@/lib/api-types";
import { hasStrongSessionSecret } from "@/lib/auth/session";
import { config } from "@/lib/config";
import { getQuota } from "@/lib/pipeline/run";
import { getStore } from "@/lib/storage";

export const GET = handle(async () => {
  const store = getStore();
  const [connected, quota, runs] = await Promise.all([store.ping(), getQuota(), store.listRuns(200)]);
  const body: StatusResponse = {
    placesKeyConnected: !config.demoMode,
    demoMode: config.demoMode,
    storage: { kind: store.kind, connected, persistent: store.kind === "redis" },
    sessionSecretSet: hasStrongSessionSecret(),
    quota,
    totals: {
      runs: runs.length,
      agencies: runs.reduce((n, r) => n + r.counts.kept, 0),
      withEmail: runs.reduce((n, r) => n + r.counts.withEmail, 0),
      emails: runs.reduce((n, r) => n + r.counts.emails, 0),
    },
    recentRuns: runs.slice(0, 6),
  };
  return NextResponse.json(body);
});
