import { describe, expect, it } from "vitest";
import { dedupePlaces, defaultSort, dropReason, normaliseWebsite, toAgency, type RawPlace } from "@/lib/pipeline/clean";
import { offsetKm } from "@/lib/places/geo";
import { DEFAULT_CENTER, type Agency } from "@/lib/types";

const raw = (id: string, dxKm = 0, extra: Partial<RawPlace> = {}): RawPlace => {
  const p = offsetKm(DEFAULT_CENTER, dxKm, 0);
  return { id, displayName: { text: id }, location: { latitude: p.lat, longitude: p.lng }, ...extra };
};

describe("dropReason", () => {
  it("drops permanently closed businesses", () => {
    expect(dropReason(raw("a", 1, { businessStatus: "CLOSED_PERMANENTLY" }), DEFAULT_CENTER, 16)).toBe("closed");
  });
  it("keeps temporarily closed ones", () => {
    expect(dropReason(raw("a", 1, { businessStatus: "CLOSED_TEMPORARILY" }), DEFAULT_CENTER, 16)).toBeNull();
  });
  it("drops places outside the radius", () => {
    expect(dropReason(raw("a", 20), DEFAULT_CENTER, 16)).toBe("outside");
    expect(dropReason(raw("a", 15), DEFAULT_CENTER, 16)).toBeNull();
  });
  it("drops places without a location", () => {
    expect(dropReason({ id: "x" }, DEFAULT_CENTER, 16)).toBe("no-location");
  });
});

describe("dedupePlaces", () => {
  const a1 = toAgency(raw("A", 1), DEFAULT_CENTER, "seo agency")!;
  const a2 = toAgency(raw("A", 1, { rating: 4.5 }), DEFAULT_CENTER, "branding agency")!;
  const b = toAgency(raw("B", 2), DEFAULT_CENTER, "seo agency")!;

  it("deduplicates by place id and merges keywords", () => {
    const out = dedupePlaces([], [a1, b, a2]);
    expect(out).toHaveLength(2);
    const a = out.find((x) => x.placeId === "A")!;
    expect(a.keywords.sort()).toEqual(["branding agency", "seo agency"]);
    expect(a.rating).toBe(4.5); // refreshed Places field
  });

  it("preserves scan results already gathered", () => {
    const scanned: Agency = { ...a1, scan: "done", emails: [{ address: "hi@a.com", type: "same-domain", mxValid: true }] };
    const [out] = dedupePlaces([scanned], [a2]);
    expect(out.scan).toBe("done");
    expect(out.emails).toHaveLength(1);
  });

  it("computes distance from the centre", () => {
    expect(a1.distanceKm).toBeCloseTo(1, 1);
  });
});

describe("defaultSort", () => {
  it("puts same-domain emails first, then review count desc", () => {
    const base = toAgency(raw("x"), DEFAULT_CENTER, "k")!;
    const list: Agency[] = [
      { ...base, placeId: "noemail-big", reviewCount: 999 },
      { ...base, placeId: "free", reviewCount: 50, emails: [{ address: "a@gmail.com", type: "free-mail", mxValid: null }] },
      { ...base, placeId: "same-small", reviewCount: 5, emails: [{ address: "a@x.com", type: "same-domain", mxValid: null }] },
      { ...base, placeId: "same-big", reviewCount: 80, emails: [{ address: "a@y.com", type: "same-domain", mxValid: null }] },
    ];
    expect(list.sort(defaultSort).map((a) => a.placeId)).toEqual(["same-big", "same-small", "free", "noemail-big"]);
  });
});

describe("normaliseWebsite", () => {
  it("strips utm params and rejects non-http", () => {
    expect(normaliseWebsite("https://foo.my/?utm_source=google&x=1")).toBe("https://foo.my/?x=1");
    expect(normaliseWebsite("foo.com.my")).toBe("https://foo.com.my/");
    expect(normaliseWebsite("ftp://x.com")).toBeUndefined();
  });
});
