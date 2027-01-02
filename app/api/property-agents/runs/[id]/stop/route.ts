import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { stopPropertyRun } from "@/lib/property/pipeline";

export const POST = handle(async (_req: Request, ctx: RouteContext<"/api/property-agents/runs/[id]/stop">) => {
  const { id } = await ctx.params;
  return NextResponse.json({ ok: true, run: await stopPropertyRun(id) });
});
