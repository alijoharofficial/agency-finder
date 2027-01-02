import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import type { TestKeyResponse } from "@/lib/api-types";
import { config } from "@/lib/config";
import { GoogleCapError, refundGoogle, reserveGoogle } from "@/lib/limits";
import { explainPlacesError } from "@/lib/places/errors";
import { PlacesApiError, searchText } from "@/lib/places/google";
import { DEFAULT_CENTER } from "@/lib/types";

/** Older Google key test (kept for compatibility). Settings now uses /api/settings/test/google. */
export const POST = handle(async () => {
  if (config.demoMode) {
    return NextResponse.json({ ok: false, message: "GOOGLE_PLACES_API_KEY is not set — the app is in demo mode." } satisfies TestKeyResponse);
  }
  let reserved = false;
  try {
    // Cheapest possible call: one result, id-only field mask. Counted as a "Test connection" request.
    const res = await searchText({
      keyword: "marketing agency",
      cell: { ...DEFAULT_CENTER, radiusM: 2000 },
      pageSize: 1,
      fieldMask: "places.id",
      maxRetries: 0,
      beforeRequest: async () => {
        await reserveGoogle("test", "search");
        reserved = true;
      },
      afterFailure: async () => {
        if (reserved) await refundGoogle("test", "search"); // only successful requests count
        reserved = false;
      },
    });
    return NextResponse.json({
      ok: true,
      message: `API key works — Places API (New) responded with ${res.places.length} result(s). 1 successful request counted.`,
    } satisfies TestKeyResponse);
  } catch (err) {
    if (err instanceof GoogleCapError) return NextResponse.json({ ok: false, message: err.message } satisfies TestKeyResponse);
    const e = err instanceof PlacesApiError ? err : new PlacesApiError((err as Error).message, 0, true, "network");
    return NextResponse.json({ ok: false, message: explainPlacesError(e).text } satisfies TestKeyResponse);
  }
});
