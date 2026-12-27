import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { RunError } from "@/lib/pipeline/errors";
import { getJobRun } from "@/lib/jobs/store";

export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/jobs/runs/[id]">) => {
  const { id } = await ctx.params;
  const run = await getJobRun(id);
  if (!run) throw new RunError("Job Finder run not found (it may have expired).", 404);
  return NextResponse.json({ ok: true, run });
});
