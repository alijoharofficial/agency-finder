import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { createPropertyRun } from "@/lib/property/pipeline";
import { propertySearchSchema } from "@/lib/property/schemas";
import { listPropertyRuns } from "@/lib/property/store";

export const GET = handle(async () => NextResponse.json({ ok: true, runs: await listPropertyRuns() }));

/** Create a search. Needs `confirmed: true` (the estimate was shown and accepted). */
export const POST = handle(async (req: Request) => {
  const input = propertySearchSchema.parse(await req.json().catch(() => ({})));
  return NextResponse.json({ ok: true, run: await createPropertyRun(input) });
});
