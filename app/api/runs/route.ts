import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import type { CreateRunResponse, RunsResponse } from "@/lib/api-types";
import { createRun } from "@/lib/pipeline/run";
import { runParamsSchema } from "@/lib/schemas";
import { getStore } from "@/lib/storage";
import { toSummary } from "@/lib/types";

export const GET = handle(async () => {
  const runs = await getStore().listRuns(200);
  return NextResponse.json({ runs } satisfies RunsResponse);
});

export const POST = handle(async (req: Request) => {
  const params = runParamsSchema.parse(await req.json().catch(() => ({})));
  const run = await createRun(params);
  return NextResponse.json({ run: toSummary(run) } satisfies CreateRunResponse, { status: 201 });
});
