import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { rescanAgent } from "@/lib/property/pipeline";

export const maxDuration = 60;

/** Check the agent's website again (no Google request, no credits). */
export const POST = handle(async (_req: Request, ctx: RouteContext<"/api/property-agents/agents/[placeId]/rescan">) => {
  const { placeId } = await ctx.params;
  return NextResponse.json({ ok: true, agent: await rescanAgent(decodeURIComponent(placeId)) });
});
