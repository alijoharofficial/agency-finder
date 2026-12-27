import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { stepJobRun } from "@/lib/jobs/pipeline";

export const maxDuration = 60;

/** Run the next JSearch query. The client calls this in sequence until status is no longer "running". */
export const POST = handle(async (_req: Request, ctx: RouteContext<"/api/jobs/runs/[id]/step">) => {
  const { id } = await ctx.params;
  return NextResponse.json({ ok: true, run: await stepJobRun(id) });
});
