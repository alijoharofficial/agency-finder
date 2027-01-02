import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { estimatePropertySearch } from "@/lib/property/pipeline";
import { propertyEstimateSchema } from "@/lib/property/schemas";

/** The most Google requests a search may use (no request is made). */
export const GET = handle(async (req: Request) => {
  const q = propertyEstimateSchema.parse(Object.fromEntries(new URL(req.url).searchParams));
  return NextResponse.json({ ok: true, estimate: await estimatePropertySearch({ maxRequests: q.maxRequests }) });
});
