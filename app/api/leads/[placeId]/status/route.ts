import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { statusSchema } from "@/lib/schemas";
import { getStore } from "@/lib/storage";

export const PATCH = handle(async (req: Request, ctx: RouteContext<"/api/leads/[placeId]/status">) => {
  const { placeId } = await ctx.params;
  const { status } = statusSchema.parse(await req.json().catch(() => ({})));
  await getStore().setStatus(placeId, status);
  return NextResponse.json({ ok: true, placeId, status });
});
