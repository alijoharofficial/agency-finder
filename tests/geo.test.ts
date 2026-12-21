import { describe, expect, it } from "vitest";
import { generateGrid, haversineKm, milesToKm, offsetKm, parseLatLng, estimateRequests } from "@/lib/places/geo";
import { DEFAULT_CENTER } from "@/lib/types";

describe("haversineKm", () => {
  it("is zero for the same point", () => {
    expect(haversineKm(DEFAULT_CENTER, DEFAULT_CENTER)).toBe(0);
  });
  it("matches a known distance (KLCC → KLIA ≈ 45 km)", () => {
    const klcc = { lat: 3.1579, lng: 101.7116 };
    const klia = { lat: 2.7456, lng: 101.7072 };
    expect(haversineKm(klcc, klia)).toBeGreaterThan(45);
    expect(haversineKm(klcc, klia)).toBeLessThan(46.5);
  });
  it("is symmetric", () => {
    const a = { lat: 3.1, lng: 101.6 };
    const b = { lat: 3.3, lng: 101.9 };
    expect(haversineKm(a, b)).toBeCloseTo(haversineKm(b, a), 10);
  });
  it("agrees with offsetKm", () => {
    const p = offsetKm(DEFAULT_CENTER, 3, 4);
    expect(haversineKm(DEFAULT_CENTER, p)).toBeCloseTo(5, 1);
  });
});

describe("generateGrid", () => {
  const radiusKm = milesToKm(10);
  const cells = generateGrid(DEFAULT_CENTER, radiusKm, 3);

  it("keeps only cells whose centre lies inside the circle", () => {
    expect(cells.length).toBeGreaterThan(20);
    for (const c of cells) expect(haversineKm(DEFAULT_CENTER, c)).toBeLessThanOrEqual(radiusKm + 0.01);
  });

  it("includes the centre cell and uses the requested cell radius", () => {
    expect(cells.some((c) => haversineKm(DEFAULT_CENTER, c) < 0.01)).toBe(true);
    expect(cells.every((c) => c.radiusM === 3000)).toBe(true);
  });

  it("covers sample points inside the circle (overlapping cells)", () => {
    // Points well inside the circle must be within one cell radius of some cell centre.
    for (let i = 0; i < 200; i++) {
      const ang = (i * 137.5 * Math.PI) / 180;
      const r = Math.sqrt(i / 200) * (radiusKm - 3);
      const p = offsetKm(DEFAULT_CENTER, Math.cos(ang) * r, Math.sin(ang) * r);
      const nearest = Math.min(...cells.map((c) => haversineKm(p, c)));
      expect(nearest).toBeLessThanOrEqual(3.05);
    }
  });

  it("returns a single cell when the radius is smaller than a cell", () => {
    const one = generateGrid(DEFAULT_CENTER, 2, 3);
    expect(one).toHaveLength(1);
    expect(one[0].radiusM).toBe(2000);
  });

  it("returns nothing for invalid input", () => {
    expect(generateGrid(DEFAULT_CENTER, 0, 3)).toEqual([]);
    expect(generateGrid(DEFAULT_CENTER, 10, 0)).toEqual([]);
  });

  it("default 10 mi / 8 keywords / 1 page fits under the 300 request cap", () => {
    const est = estimateRequests(DEFAULT_CENTER, 10, 3, 8, 1);
    expect(est.requests).toBe(est.cells * 8);
    expect(est.requests).toBeLessThanOrEqual(300);
  });
});

describe("parseLatLng", () => {
  it("parses comma separated input", () => {
    expect(parseLatLng("3.1390, 101.6869")).toEqual({ lat: 3.139, lng: 101.6869 });
    expect(parseLatLng("(3.1390,101.6869)")).toEqual({ lat: 3.139, lng: 101.6869 });
    expect(parseLatLng("3.1390 101.6869")).toEqual({ lat: 3.139, lng: 101.6869 });
  });
  it("rejects garbage and out-of-range values", () => {
    expect(parseLatLng("hello")).toBeNull();
    expect(parseLatLng("95, 10")).toBeNull();
  });
});
