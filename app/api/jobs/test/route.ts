import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import type { TestKeyResponse } from "@/lib/api-types";
import { jsearchConfig, jsearchSearch } from "@/lib/jobs/jsearch";

/** Test JSEARCH_API_KEY with one real search (uses 1 of the monthly requests). */
export const POST = handle(async () => {
  if (!jsearchConfig.configured) return NextResponse.json({ ok: false, message: "JSEARCH_API_KEY not set." } satisfies TestKeyResponse);
  try {
    const jobs = await jsearchSearch({ query: "digital marketing in Kuala Lumpur", datePosted: "week", remote: false });
    return NextResponse.json({ ok: true, message: `JSearch key works — ${jobs.length} jobs returned (1 request used).` } satisfies TestKeyResponse);
  } catch (err) {
    return NextResponse.json({ ok: false, message: (err as Error).message } satisfies TestKeyResponse);
  }
});
