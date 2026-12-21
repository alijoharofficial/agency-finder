import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { stopRun } from "@/lib/pipeline/run";

export const POST = handle(async (_req: Request, ctx: RouteContext<"/api/runs/[id]/stop">) => {
  const { id } = await ctx.params;
  return NextResponse.json({ run: await stopRun(id) });
});
