import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { stepPropertyRun } from "@/lib/property/pipeline";

export const maxDuration = 60;

/** Next search / website-check step. The client calls this until status is no longer "running". */
export const POST = handle(async (_req: Request, ctx: RouteContext<"/api/property-agents/runs/[id]/step">) => {
  const { id } = await ctx.params;
  return NextResponse.json({ ok: true, run: await stepPropertyRun(id) });
});
