import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import type { TestKeyResponse } from "@/lib/api-types";
import { config, currentMonthKey } from "@/lib/config";
import { DEFAULT_CENTER } from "@/lib/types";
import { PlacesApiError, searchText } from "@/lib/places/google";
import { getStore } from "@/lib/storage";

export const POST = handle(async () => {
  if (config.demoMode) {
    return NextResponse.json({ ok: false, message: "GOOGLE_PLACES_API_KEY is not set — the app is in demo mode." } satisfies TestKeyResponse);
  }
  const store = getStore();
  const month = currentMonthKey();
  if ((await store.getUsage(month)) >= config.maxRequestsPerMonth) {
    return NextResponse.json({ ok: false, message: "Monthly request cap reached — test skipped to protect your quota." } satisfies TestKeyResponse);
  }
  try {
    // Cheapest possible call: one result, id-only field mask. Still counted toward the monthly cap.
    const res = await searchText({
      keyword: "marketing agency",
      cell: { ...DEFAULT_CENTER, radiusM: 2000 },
      pageSize: 1,
      fieldMask: "places.id",
      maxRetries: 0,
      beforeRequest: async () => {
        await store.incrUsage(month, 1);
      },
      afterFailure: async () => {
        await store.incrUsage(month, -1); // only successful requests count
      },
    });
    return NextResponse.json({
      ok: true,
      message: `API key works — Places API (New) responded with ${res.places.length} result(s). 1 successful request counted.`,
    } satisfies TestKeyResponse);
  } catch (err) {
    const msg = err instanceof PlacesApiError ? err.message : (err as Error).message;
    return NextResponse.json({ ok: false, message: msg } satisfies TestKeyResponse);
  }
});
