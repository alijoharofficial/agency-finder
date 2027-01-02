import { describe, expect, it } from "vitest";
import { chooseEmail, emailType, rankEmails, rejectReason } from "@/lib/property/email-check";
import { areaSteps, cityAreas, initialQueue, nextPage, requestBudget } from "@/lib/property/search-plan";
import { formatUsPhone, pageEmails, siteName, sitePhone } from "@/lib/property/site";

const ctx = { siteDomain: "janeriveraaz.com", agentName: "Jane Rivera", siteName: "Jane Rivera Realtor" };

describe("email check", () => {
  it("accepts only the agent's own domain, a personal mailbox or a brokerage domain", () => {
    expect(rejectReason("jane@janeriveraaz.com", ctx)).toBeUndefined();
    expect(rejectReason("janerivera@gmail.com", ctx)).toBeUndefined();
    expect(rejectReason("jane.rivera@kw.com", ctx)).toBeUndefined();
    expect(rejectReason("jane@mesahomesteam.com", ctx)).toMatch(/does not match the website or brokerage/); // another business, even if it looks like real estate
  });

  it("rejects bad format, placeholders, role addresses, image names, vendors and other companies", () => {
    expect(rejectReason("jane@@x.com", ctx)).toMatch(/format/);
    expect(rejectReason("name@example.com", ctx)).toBeDefined();
    expect(rejectReason("test@janeriveraaz.com", ctx)).toBeDefined();
    for (const l of ["noreply", "no-reply", "privacy", "abuse", "webmaster"]) expect(rejectReason(`${l}@janeriveraaz.com`, ctx)).toBeDefined();
    expect(rejectReason("logo@2x.png", ctx)).toBeDefined();
    expect(rejectReason("support@kvcore.com", ctx)).toBeDefined();
    expect(rejectReason("jane@kvcore.com", ctx)).toMatch(/builder|vendor/);
    expect(rejectReason("hello@wix.com", ctx)).toBeDefined();
    expect(rejectReason("abc123@sentry.io", ctx)).toBeDefined();
    expect(rejectReason("dev@pixelcraftstudio.com", ctx)).toMatch(/does not match/);
  });

  it("types emails Personal, Team or Office", () => {
    expect(emailType("jane@janeriveraaz.com", ctx)).toBe("Personal");
    expect(emailType("info@janeriveraaz.com", ctx)).toBe("Office");
    expect(emailType("contact@janeriveraaz.com", ctx)).toBe("Office");
    expect(emailType("theriverateam@gmail.com", ctx)).toBe("Team");
    expect(emailType("sales@x.com", {})).toBe("Office");
  });

  it("prefers personal, then team, then office", () => {
    const r = rankEmails(
      [
        { address: "info@janeriveraaz.com", page: "/" },
        { address: "team@janeriveraaz.com", page: "/team" },
        { address: "jane@janeriveraaz.com", page: "/contact" },
        { address: "noreply@janeriveraaz.com", page: "/" },
      ],
      ctx,
    );
    expect(r.ok.map((e) => e.type)).toEqual(["Personal", "Team", "Office"]);
    expect(r.ok[0].page).toBe("/contact");
    expect(r.rejected.map((x) => x.address)).toEqual(["noreply@janeriveraaz.com"]);
  });

  it("needs MX records; never uses a domain without them", async () => {
    const mx = async (d: string) => d !== "janeriveraaz.com";
    const none = await chooseEmail([{ address: "jane@janeriveraaz.com", page: "/" }], ctx, mx);
    expect(none.chosen).toBeUndefined();
    expect(none.rejected[0].reason).toMatch(/no mail server/);
    const failed = await chooseEmail([{ address: "jane@janeriveraaz.com", page: "/" }], ctx, async () => null);
    expect(failed.chosen).toBeUndefined();
    const next = await chooseEmail(
      [
        { address: "jane@janeriveraaz.com", page: "/" },
        { address: "janerivera@gmail.com", page: "/about" },
      ],
      ctx,
      mx,
    );
    expect(next.chosen?.address).toBe("janerivera@gmail.com");
  });
});

describe("website reader", () => {
  it("reads mailto and simple hidden formats, with the page", () => {
    const html = `<a href="mailto:jane@janeriveraaz.com?subject=Hi">Email</a> or write to dan [at] janeriveraaz [dot] com`;
    const e = pageEmails(html, "https://janeriveraaz.com/contact").map((x) => x.address);
    expect(e).toContain("jane@janeriveraaz.com");
    expect(e).toContain("dan@janeriveraaz.com");
  });
  it("reads the phone from JSON-LD, tel: links or text, and the site name", () => {
    expect(sitePhone(`<script type="application/ld+json">{"@type":"RealEstateAgent","name":"Jane Rivera","telephone":"+1 480-555-0101"}</script>`)).toBe("(480) 555-0101");
    expect(sitePhone(`<a href="tel:+14805550199">Call</a>`)).toBe("(480) 555-0199");
    expect(sitePhone(`<p>Call 480.555.0142 today</p>`)).toBe("(480) 555-0142");
    expect(sitePhone(`<p>No phone here 12345</p>`)).toBeUndefined();
    expect(formatUsPhone("555-0100")).toBeUndefined();
    expect(siteName(`<script type="application/ld+json">{"@type":"RealEstateAgent","name":"Jane Rivera"}</script>`)).toBe("Jane Rivera");
    expect(siteName(`<meta property="og:site_name" content="Saguaro Team">`)).toBe("Saguaro Team");
    expect(siteName(`<title>Desert Keys Homes | Mesa AZ Realtor</title>`)).toBe("Desert Keys Homes");
    expect(siteName(`<title>Home</title>`)).toBeUndefined();
  });
});

describe("search plan", () => {
  it("each city: every term, then a marker that plans its smaller areas", () => {
    const q = initialQueue(["Mesa", "Gilbert"], ["realtor", "real estate agent"]);
    expect(q.map((s) => (s.planAreas ? `${s.city}:areas` : `${s.city}:${s.term}`))).toEqual(["Mesa:realtor", "Mesa:real estate agent", "Mesa:areas", "Gilbert:realtor", "Gilbert:real estate agent", "Gilbert:areas"]);
  });
  it("follows next pages up to 3 (2 in areas)", () => {
    const s = { city: "Mesa", term: "realtor", page: 1 };
    expect(nextPage(s, "t1")).toMatchObject({ page: 2, pageToken: "t1" });
    expect(nextPage({ ...s, page: 3 }, "t")).toBeNull();
    expect(nextPage(s, undefined)).toBeNull();
    expect(nextPage({ ...s, page: 2, area: { lat: 0, lng: 0, radiusM: 1, label: "x" } }, "t")).toBeNull();
  });
  it("splits a city into 4 areas from result locations, or none without enough", () => {
    const pts = [
      { lat: 33.42, lng: -111.83 },
      { lat: 33.45, lng: -111.8 },
      { lat: 33.39, lng: -111.86 },
      { lat: 33.41, lng: -111.75 },
    ];
    const a = cityAreas(pts);
    expect(a.map((x) => x.label)).toEqual(["north-east", "north-west", "south-east", "south-west"]);
    expect(a.every((x) => x.radiusM >= 2000 && x.radiusM <= 10000)).toBe(true);
    expect(cityAreas(pts.slice(0, 2))).toEqual([]);
    expect(areaSteps("Mesa", ["realtor", "real estate agent"], pts)).toHaveLength(8);
  });
  it("request budget is the smallest of your choice and the per-search, daily and monthly limits", () => {
    expect(requestBudget({ perRun: 10, dailyLimit: 30, dailyUsed: 0, monthlyStartable: 900 })).toMatchObject({ max: 10, limitedBy: "per-search limit" });
    expect(requestBudget({ asked: 3, perRun: 10, dailyLimit: 30, dailyUsed: 0, monthlyStartable: 900 })).toMatchObject({ max: 3, limitedBy: "your choice" });
    expect(requestBudget({ perRun: 10, dailyLimit: 30, dailyUsed: 26, monthlyStartable: 900 })).toMatchObject({ max: 4, limitedBy: "daily limit" });
    expect(requestBudget({ perRun: 10, dailyLimit: 30, dailyUsed: 0, monthlyStartable: 0 })).toMatchObject({ max: 0, limitedBy: "monthly limit" });
  });
});
