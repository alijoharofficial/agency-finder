import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { reprocessJobRun } from "@/lib/jobs/pipeline";

export const maxDuration = 60;

/** Rebuild a run from its saved JSearch responses — no API calls. */
export const POST = handle(async (_req: Request, ctx: RouteContext<"/api/jobs/runs/[id]/reprocess">) => {
  const { id } = await ctx.params;
  return NextResponse.json({ ok: true, run: await reprocessJobRun(id) });
});
