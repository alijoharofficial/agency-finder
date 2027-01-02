import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { estimatePropertySearch } from "@/lib/property/pipeline";
import { propertyEstimateSchema } from "@/lib/property/schemas";

/** Google requests a search would use (no request is made). */
export const GET = handle(async (req: Request) => {
  const q = propertyEstimateSchema.parse(Object.fromEntries(new URL(req.url).searchParams));
  const split = (s: string) => s.split("|").map((x) => x.trim()).filter(Boolean);
  return NextResponse.json({ ok: true, estimate: await estimatePropertySearch({ cities: split(q.cities), terms: split(q.terms), limit: q.limit }) });
});
