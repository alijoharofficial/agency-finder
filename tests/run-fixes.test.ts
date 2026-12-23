import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { currentMonthKey } from "@/lib/config";
import { createRun, stepRun } from "@/lib/pipeline/run";
import { offsetKm } from "@/lib/places/geo";
import { getStore } from "@/lib/storage";
import { RedisStore, rawValues } from "@/lib/storage/redis";
import { DEFAULT_CENTER, type Agency, type RunParams } from "@/lib/types";

const params = (over: Partial<RunParams> = {}): RunParams => ({
  center: DEFAULT_CENTER,
  radiusMiles: 6,
  keywords: ["seo agency", "branding agency"],
  scanWebsites: false,
  skipPrevious: false,
  maxPages: 1,
  cellKm: 3,
  ...over,
});

const place = (id: string, i: number) => {
  const p = offsetKm(DEFAULT_CENTER, (i % 40) * 0.05, Math.floor(i / 40) * 0.05);
  return { id, displayName: { text: `Agency ${id}` }, location: { latitude: p.lat, longitude: p.lng }, businessStatus: "OPERATIONAL" };
};

async function drive(id: string, max = 200) {
  const steps = [];
  for (let i = 0; i < max; i++) {
    const r = await stepRun(id);
    steps.push(r);
    if (r.run.status !== "running") break;
  }
  return steps;
}

beforeEach(() => {
  process.env.GOOGLE_PLACES_API_KEY = "test-key";
  process.env.MAX_REQUESTS_PER_RUN = "300";
  process.env.MAX_REQUESTS_PER_MONTH = "100000";
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.GOOGLE_PLACES_API_KEY;
});

describe("Redis raw replies (the 'Unexpected token C … is not valid JSON' bug)", () => {
  it("rawValues reads arrays and objects, skipping nulls", () => {
    expect(rawValues(["a", null, "b"])).toEqual(["a", "b"]);
    expect(rawValues({ x: "a", y: null })).toEqual(["a"]);
    expect(rawValues(null)).toEqual([]);
  });

  it("getPlaces never parses field names (HGETALL raw mode returns [field, value, …])", async () => {
    const store = new RedisStore("https://example.invalid", "t", 60);
    const a = { placeId: "ChIJabc", name: "A" } as Agency;
    const b = { placeId: "CHUNG8yRz", name: "B" } as Agency;
    const data: Record<string, string> = { [a.placeId]: JSON.stringify(a), [b.placeId]: JSON.stringify(b) };
    // Fake client behaving like Upstash with automaticDeserialization: false.
    (store as unknown as { redis: unknown }).redis = {
      hkeys: async () => Object.keys(data),
      hgetall: async () => Object.entries(data).flat(),
      hmget: async (_k: string, ...ids: string[]) => ids.map((id) => data[id] ?? null),
    };
    const out = await store.getPlaces("run1");
    expect(out.map((p) => p.placeId).sort()).toEqual(["CHUNG8yRz", "ChIJabc"]);
    expect(await store.getPlacesByIds("run1", ["missing", "ChIJabc"])).toHaveLength(1);
  });
});

describe("Google 429 handling", () => {
  it("stops searching at once, keeps results, counts only successful requests, and still finishes", async () => {
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls++;
        if (calls > 3) {
          return new Response(JSON.stringify({ error: { message: "Quota exceeded for quota metric 'SearchTextRequest per day'", status: "RESOURCE_EXHAUSTED" } }), {
            status: 429,
            headers: { "content-type": "application/json" },
          });
        }
        return new Response(JSON.stringify({ places: [place(`ok${calls}`, calls)] }), { status: 200, headers: { "content-type": "application/json" } });
      }),
    );
    const month = currentMonthKey();
    const before = await getStore().getUsage(month);
    const run = await createRun(params());
    const steps = await drive(run.id);
    const last = steps.at(-1)!.run;

    expect(last.status).toBe("done");
    expect(last.capHit).toBe("google");
    expect(last.counts.kept).toBe(3);
    expect(last.requestsUsed).toBe(3); // failed 429 attempts are not counted
    expect(await getStore().getUsage(month)).toBe(before + 3);
    // Batch of 10 at concurrency 4: at most the 4 in flight when the first 429 arrived + 3 ok — no retry loop.
    expect(calls).toBeLessThanOrEqual(8);
    expect(steps.filter((s) => s.run.stage === "searching").length).toBeLessThanOrEqual(1);
    expect(last.log.some((l) => /429/.test(l.msg))).toBe(true);
  });
});

describe("cleaning in batches", () => {
  it("processes stored places in batches of ≤100 and never returns the full list at once", async () => {
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls++;
        const places = Array.from({ length: 20 }, (_, i) => place(`c${calls}_${i}`, calls * 20 + i));
        return new Response(JSON.stringify({ places }), { status: 200, headers: { "content-type": "application/json" } });
      }),
    );
    const run = await createRun(params());
    const steps = await drive(run.id);
    const cleaning = steps.filter((s, i) => i > 0 && steps[i - 1].run.stage === "cleaning");
    const total = steps.at(-1)!.run.counts.kept;
    expect(total).toBeGreaterThan(100);
    expect(cleaning.length).toBe(Math.ceil(total / 100));
    for (const s of cleaning) {
      expect(s.replace).toBeFalsy();
      expect(s.places.length).toBeLessThanOrEqual(100);
    }
    expect(steps.at(-1)!.run.status).toBe("done");
  });
});
