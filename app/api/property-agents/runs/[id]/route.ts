import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { RunError } from "@/lib/pipeline/errors";
import { getPropertyRun } from "@/lib/property/store";

export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/property-agents/runs/[id]">) => {
  const { id } = await ctx.params;
  const run = await getPropertyRun(id);
  if (!run) throw new RunError("Property search not found (Google data is kept 30 days).", 404);
  return NextResponse.json({ ok: true, run });
});
