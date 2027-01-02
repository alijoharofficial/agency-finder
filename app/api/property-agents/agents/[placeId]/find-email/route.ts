import { NextResponse } from "next/server";
import { z } from "zod";
import { handle } from "@/lib/api";
import { findEmail, findEmailPlan } from "@/lib/property/pipeline";

export const maxDuration = 60;

/** What "Find email" would cost (no credits used). */
export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/property-agents/agents/[placeId]/find-email">) => {
  const { placeId } = await ctx.params;
  return NextResponse.json({ ok: true, plan: await findEmailPlan(decodeURIComponent(placeId)) });
});

/** Hunter, then Snov.io — only when the website has no email and you confirmed the credit cost. */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/property-agents/agents/[placeId]/find-email">) => {
  const { placeId } = await ctx.params;
  const { confirmed } = z.object({ confirmed: z.boolean().default(false) }).parse(await req.json().catch(() => ({})));
  return NextResponse.json({ ok: true, ...(await findEmail(decodeURIComponent(placeId), confirmed)) });
});
