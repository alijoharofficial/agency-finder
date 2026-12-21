import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRun, stepRun } from "@/lib/pipeline/run";
import { offsetKm } from "@/lib/places/geo";
import { DEFAULT_CENTER, type RunParams } from "@/lib/types";

const params = (over: Partial<RunParams> = {}): RunParams => ({
  center: DEFAULT_CENTER,
  radiusMiles: 2,
  keywords: ["seo agency", "branding agency"],
  scanWebsites: false,
  skipPrevious: false,
  maxPages: 1,
  cellKm: 3,
  ...over,
});

let calls = 0;

beforeEach(() => {
  calls = 0;
  process.env.GOOGLE_PLACES_API_KEY = "test-key";
  process.env.MAX_REQUESTS_PER_RUN = "300";
  process.env.MAX_REQUESTS_PER_MONTH = "900";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit) => {
      calls++;
      const headers = init.headers as Record<string, string>;
      expect(headers["X-Goog-Api-Key"]).toBe("test-key");
      expect(headers["X-Goog-FieldMask"]).toContain("places.websiteUri");
      const body = JSON.parse(String(init.body));
      expect(body.regionCode).toBe("MY");
      expect(body.locationBias.circle.radius).toBeGreaterThan(0);
      const p = offsetKm(DEFAULT_CENTER, calls * 0.1, 0);
      return new Response(
        JSON.stringify({
          places: [
            { id: `p${calls}`, displayName: { text: `Agency ${calls}` }, location: { latitude: p.lat, longitude: p.lng }, businessStatus: "OPERATIONAL" },
            { id: "shared", displayName: { text: "Shared" }, location: { latitude: DEFAULT_CENTER.lat, longitude: DEFAULT_CENTER.lng } },
            { id: `far${calls}`, displayName: { text: "Far" }, location: { latitude: DEFAULT_CENTER.lat + 1, longitude: DEFAULT_CENTER.lng } },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.GOOGLE_PLACES_API_KEY;
});

async function drive(id: string) {
  let r;
  for (let i = 0; i < 50; i++) {
    r = await stepRun(id);
    if (r.run.status !== "running") break;
  }
  return r!;
}

describe("run pipeline (mocked Places API)", () => {
  it("blocks a run whose estimate exceeds the per-run cap", async () => {
    process.env.MAX_REQUESTS_PER_RUN = "1";
    await expect(createRun(params())).rejects.toThrow(/MAX_REQUESTS_PER_RUN/);
    expect(calls).toBe(0);
  });

  it("searches every cell × keyword, dedupes and drops places outside the radius", async () => {
    const run = await createRun(params());
    const r = await drive(run.id);
    expect(r.run.status).toBe("done");
    expect(r.run.requestsUsed).toBe(calls);
    expect(calls).toBe(run.cells.length * 2);
    // one unique "p<n>" per request + one shared place; "far" places dropped
    expect(r.run.counts.kept).toBe(calls + 1);
    expect(r.run.counts.droppedOutside).toBe(calls);
  });

  it("stops cleanly when the monthly cap is reached mid-run", async () => {
    const run = await createRun(params({ radiusMiles: 6 }));
    // Lower the monthly cap after creation to simulate other usage this month.
    const { getStore } = await import("@/lib/storage");
    const { currentMonthKey } = await import("@/lib/config");
    const used = await getStore().getUsage(currentMonthKey());
    process.env.MAX_REQUESTS_PER_MONTH = String(used + 3);
    const r = await drive(run.id);
    expect(r.run.capHit).toBe("month");
    expect(r.run.status).toBe("done");
    expect(r.run.requestsUsed).toBe(3);
    expect(calls).toBe(3);
    expect(await getStore().getUsage(currentMonthKey())).toBe(used + 3);
  });
});
