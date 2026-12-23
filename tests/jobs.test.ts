import { describe, expect, it, vi } from "vitest";
import { startJob } from "@/lib/pipeline/jobs";
import { createRun, stepRun } from "@/lib/pipeline/run";
import { getStore } from "@/lib/storage";
import { DEFAULT_CENTER, type RunParams } from "@/lib/types";

const params = (over: Partial<RunParams> = {}): RunParams => ({
  center: DEFAULT_CENTER,
  radiusMiles: 10,
  keywords: ["digital marketing agency"],
  scanWebsites: false,
  skipPrevious: false,
  maxPages: 1,
  cellKm: 5,
  ...over,
});

export async function driveAll(id: string, max = 300) {
  let r = await stepRun(id);
  for (let i = 0; i < max && (r.run.status === "running" || r.run.job?.status === "running"); i++) r = await stepRun(id);
  return r;
}

describe("Scan emails job (demo mode)", () => {
  it("scans a finished run's websites in batches without calling Google", async () => {
    delete process.env.GOOGLE_PLACES_API_KEY; // demo mode
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const run = await createRun(params());
    const searched = await driveAll(run.id);
    expect(searched.run.status).toBe("done");
    expect(searched.run.counts.scanned).toBe(0);

    const started = await startJob(run.id, "scan");
    expect(started.job?.status).toBe("running");
    expect(started.job?.total).toBe(searched.run.counts.withWebsite);
    await expect(startJob(run.id, "enrich")).rejects.toThrow(/still running/);

    const batches: number[] = [];
    let r = await stepRun(run.id);
    batches.push(r.places.length);
    while (r.run.job?.status === "running") {
      r = await stepRun(run.id);
      batches.push(r.places.length);
    }
    expect(Math.max(...batches)).toBeLessThanOrEqual(5);
    expect(r.run.job?.status).toBe("done");
    expect(r.run.counts.scanned).toBe(r.run.counts.withWebsite);
    expect(r.run.counts.withEmail).toBeGreaterThan(0);
    expect(r.run.job?.stats.peopleFound).toBeGreaterThan(0);
    expect(fetchSpy).not.toHaveBeenCalled();

    const places = await getStore().getPlaces(run.id);
    const lantern = places.find((p) => p.placeId === "demo_lanternad");
    expect(lantern?.site?.reason).toBe("contact form only");
    const bright = places.find((p) => p.placeId === "demo_brightpixel");
    expect(bright?.people?.[0]).toMatchObject({ name: "Aisyah Rahman", email: "aisyah.rahman@brightpixel.demo" });
    expect(bright?.emails.every((e) => e.mxValid === true)).toBe(true);
    vi.unstubAllGlobals();
  });
});
