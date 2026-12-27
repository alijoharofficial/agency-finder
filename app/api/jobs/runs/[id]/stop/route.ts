import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { stopJobRun } from "@/lib/jobs/pipeline";

export const POST = handle(async (_req: Request, ctx: RouteContext<"/api/jobs/runs/[id]/stop">) => {
  const { id } = await ctx.params;
  return NextResponse.json({ ok: true, run: await stopJobRun(id) });
});
