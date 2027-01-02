import { describe, expect, it } from "vitest";
import { bestEmail, brokerageOffice, cityFromAddress, isBusinessEmail, matchBrokerage, scoreAgent, siteKeyOf } from "@/lib/property/score";
import { DEFAULT_PROPERTY_SETTINGS, PROPERTY_COLUMNS, propertyEstimate, type PropertyAgent } from "@/lib/property/types";

const B = DEFAULT_PROPERTY_SETTINGS.brokerages;
const site = (o: Partial<PropertyAgent["site"]> = {}): PropertyAgent["site"] => ({ scanned: true, working: true, homeSearch: false, leadForm: false, agentsListed: 0, pages: 3, ...o });

describe("property estimate", () => {
  it("one request per city × term; page size spreads the limit", () => {
    expect(propertyEstimate(7, 3, 25)).toEqual({ queries: 21, requests: 21, pageSize: 2 });
    expect(propertyEstimate(1, 1, 5)).toEqual({ queries: 1, requests: 1, pageSize: 5 });
    expect(propertyEstimate(1, 1, 50).pageSize).toBe(20); // Google max per request
    expect(propertyEstimate(0, 3, 25).requests).toBe(0);
  });
});

describe("scoring", () => {
  it("gives every points line with a reason and totals 100 at most", () => {
    const s = scoreAgent({ emails: [{ address: "jane@janesells.com", source: "Website", at: 0 }], site: site({ homeSearch: true, agentsListed: 1 }), phone: "(480) 555-0100", website: "https://janesells.com", review: false });
    expect(s.score).toBe(100);
    expect(s.lines.map((l) => l.points)).toEqual([30, 25, 20, 15, 10]);
    expect(s.lines.every((l) => l.reason.length > 0)).toBe(true);
  });
  it("does not count free-mail as a business email, and says why", () => {
    const s = scoreAgent({ emails: [{ address: "jane@gmail.com", source: "Website", at: 0 }], site: site(), website: "https://x.com", review: false });
    expect(s.lines[0].points).toBe(0);
    expect(s.lines[0].reason).toMatch(/free-mail/i);
  });
  it("brokerage offices lose the small-team points", () => {
    const s = scoreAgent({ emails: [], site: site({ agentsListed: 40 }), website: "https://kw.com/office", review: true, reviewReason: "Keller Williams office" });
    expect(s.lines[1].points).toBe(0);
    expect(s.lines[1].reason).toMatch(/Keller Williams/);
  });
  it("no website → no website points, reason given", () => {
    const s = scoreAgent({ emails: [], site: { ...site(), scanned: true, working: null }, review: false });
    expect(s.lines[3]).toMatchObject({ points: 0, reason: "No website on Google" });
  });
});

describe("brokerage matching", () => {
  it("matches whole words only", () => {
    expect(matchBrokerage("Keller Williams Realty Phoenix", B)).toBe("Keller Williams");
    expect(matchBrokerage("Jane Smith - RE/MAX Fine Properties", B)).toBe("RE/MAX");
    expect(matchBrokerage("Compassion Homes", B)).toBeUndefined();
  });
  it("marks offices for review, not agents working there", () => {
    expect(brokerageOffice("Keller Williams Realty Phoenix", "Keller Williams")).toBe(true);
    expect(brokerageOffice("HomeSmart", "HomeSmart")).toBe(true);
    expect(brokerageOffice("Jane Smith - Keller Williams", "Keller Williams")).toBe(false);
    expect(brokerageOffice("The Smith Team | eXp Realty", "eXp Realty")).toBe(false);
    expect(brokerageOffice("Desert Homes Group", undefined)).toBe(false);
  });
});

describe("website keys for dedupe", () => {
  it("uses the domain for own sites and domain + path for shared brokerage sites", () => {
    expect(siteKeyOf("https://www.janesells.com/contact")).toMatchObject({ key: "janesells.com", shared: false });
    expect(siteKeyOf("https://www.kw.com/agent/jane-smith")).toMatchObject({ key: "kw.com/agent", shared: true });
    expect(siteKeyOf("https://jane.kw.com/")).toMatchObject({ key: "jane.kw.com", shared: true });
    expect(siteKeyOf("https://www.facebook.com/janesellsaz")).toMatchObject({ key: "facebook.com/janesellsaz", shared: true });
    expect(siteKeyOf(undefined)).toEqual({ shared: false });
  });
});

describe("emails and address", () => {
  it("prefers a personal business address", () => {
    const e = bestEmail([
      { address: "info@janesells.com", source: "Website", at: 0 },
      { address: "jane@gmail.com", source: "Website", at: 0 },
      { address: "jane@janesells.com", source: "Hunter", at: 0 },
    ]);
    expect(e?.address).toBe("jane@janesells.com");
    expect(isBusinessEmail("a@yahoo.com")).toBe(false);
  });
  it("reads the city from a US address", () => {
    expect(cityFromAddress("123 Main St, Mesa, AZ 85201, USA", "Phoenix")).toBe("Mesa");
    expect(cityFromAddress(undefined, "Phoenix")).toBe("Phoenix");
  });
  it("export has the 19 columns in the agreed order", () => {
    expect(PROPERTY_COLUMNS.length).toBe(19);
    expect(PROPERTY_COLUMNS[0]).toBe("Agent");
    expect(PROPERTY_COLUMNS.at(-1)).toBe("Timezone");
  });
});
