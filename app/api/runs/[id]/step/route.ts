import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import type { StepResponse } from "@/lib/api-types";
import { stepRun } from "@/lib/pipeline/run";

// Each call does one small batch, well inside serverless time limits.
export const maxDuration = 60;

export const POST = handle(async (_req: Request, ctx: RouteContext<"/api/runs/[id]/step">) => {
  const { id } = await ctx.params;
  const result = await stepRun(id);
  return NextResponse.json(result satisfies StepResponse);
});
