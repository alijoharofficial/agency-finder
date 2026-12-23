import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { startJob } from "@/lib/pipeline/jobs";
import { startJobSchema } from "@/lib/schemas";

export const maxDuration = 30;

/** Start a follow-up job on a finished run: { kind: "scan" } or { kind: "enrich", limit }. */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/runs/[id]/jobs">) => {
  const { id } = await ctx.params;
  const body = startJobSchema.parse(await req.json().catch(() => ({})));
  const run = await startJob(id, body.kind, { limit: body.limit });
  return NextResponse.json({ ok: true, run });
});
