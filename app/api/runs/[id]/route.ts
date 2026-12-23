import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import type { RunDetailResponse } from "@/lib/api-types";
import { defaultSort } from "@/lib/pipeline/clean";
import { notFound } from "@/lib/pipeline/run";
import { getStore } from "@/lib/storage";
import { toSummary } from "@/lib/types";

const PAGE_MAX = 500;

/** Run summary plus one page of places (?offset=&limit=), so responses stay small on big runs. */
export const GET = handle(async (req: Request, ctx: RouteContext<"/api/runs/[id]">) => {
  const { id } = await ctx.params;
  const sp = new URL(req.url).searchParams;
  const offset = Math.max(0, Number.parseInt(sp.get("offset") ?? "0", 10) || 0);
  const limit = Math.min(PAGE_MAX, Math.max(1, Number.parseInt(sp.get("limit") ?? String(PAGE_MAX), 10) || PAGE_MAX));
  const store = getStore();
  const run = await store.getRun(id);
  if (!run) throw notFound();
  const ids = (await store.getPlaceIds(id)).sort();
  const page = ids.slice(offset, offset + limit);
  const places = (await store.getPlacesByIds(id, page)).sort(defaultSort);
  const statuses = await store.getStatuses(page);
  const next = offset + limit < ids.length ? offset + limit : null;
  return NextResponse.json({ run: toSummary(run), places, statuses, total: ids.length, nextOffset: next } satisfies RunDetailResponse);
});
