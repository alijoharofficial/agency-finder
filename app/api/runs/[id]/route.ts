import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import type { RunDetailResponse } from "@/lib/api-types";
import { defaultSort } from "@/lib/pipeline/clean";
import { notFound } from "@/lib/pipeline/run";
import { getStore } from "@/lib/storage";
import { toSummary } from "@/lib/types";

export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/runs/[id]">) => {
  const { id } = await ctx.params;
  const store = getStore();
  const run = await store.getRun(id);
  if (!run) throw notFound();
  const places = (await store.getPlaces(id)).sort(defaultSort);
  const statuses = await store.getStatuses(places.map((p) => p.placeId));
  return NextResponse.json({ run: toSummary(run), places, statuses } satisfies RunDetailResponse);
});
