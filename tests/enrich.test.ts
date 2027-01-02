import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isFatalProviderError } from "@/lib/enrich/providers/common";
import { allProviderStates, providerState, refundCredits, reserveCredits } from "@/lib/enrich/ledger";
import { mentionsAgency, parseSerperResults, serperQuery } from "@/lib/enrich/providers/serper";
import { parseSnovEmails } from "@/lib/enrich/providers/snov";
import { leadScore } from "@/lib/enrich/score";
import { bestGenericEmail, enrichAgency, mapProviderStatus, type WaterfallDeps } from "@/lib/enrich/waterfall";
import { startJob } from "@/lib/pipeline/jobs";
import { stepRun } from "@/lib/pipeline/run";
import { getStore } from "@/lib/storage";
import { DEFAULT_CENTER, type Agency, type Run } from "@/lib/types";

const agency = (over: Partial<Agency> = {}): Agency => ({
  placeId: "p1",
  name: "BrightPixel Digital Sdn Bhd",
  address: "KL",
  lat: 3.14,
  lng: 101.69,
  distanceKm: 2,
  website: "https://www.brightpixel.com.my/",
  rating: 4.8,
  reviewCount: 120,
  keywords: [],
  emails: [
    { address: "info@brightpixel.com.my", type: "same-domain", mxValid: true },
    { address: "hello@brightpixel.com.my", type: "same-domain", mxValid: true },
  ],
  socials: { linkedin: "https://www.linkedin.com/company/brightpixel" },
  scan: "done",
  ...over,
});

function deps(over: Partial<WaterfallDeps> = {}) {
  const calls: string[] = [];
  const d: WaterfallDeps = {
    mx: async () => true,
    note: () => {},
    ...over,
  };
  const wrap = <K extends "serper" | "hunterFinder" | "hunterDomain" | "snovFinder">(k: K) => {
    const f = d[k] as ((...a: unknown[]) => Promise<unknown>) | undefined;
    if (f) (d as unknown as Record<string, unknown>)[k] = async (...a: unknown[]) => (calls.push(k), f(...a));
  };
  wrap("serper");
  wrap("hunterFinder");
  wrap("hunterDomain");
  wrap("snovFinder");
  return { d, calls };
}

describe("lead score", () => {
  it("adds up the documented signals (max 100)", () => {
    const a = agency({ site: { pagesChecked: [], agencyKeywords: true, hiring: true } });
    expect(leadScore(a)).toBe(100);
    expect(leadScore(agency({ reviewCount: 500, rating: 4.0, distanceKm: 8 }))).toBe(20);
    expect(leadScore(agency({ website: undefined, scan: "skipped", reviewCount: 3, rating: 4.3, distanceKm: 5 }))).toBe(25);
  });
});

describe("decision-maker waterfall", () => {
  it("stops at the website when a named decision-maker's email is published there", async () => {
    const { d, calls } = deps({
      serper: async () => [],
      hunterFinder: async () => ({ email: "x@y.my", status: "valid" }),
      snovFinder: async () => null,
    });
    const dm = await enrichAgency(
      agency({ people: [{ name: "Aisyah Rahman", title: "Founder & CEO", email: "aisyah@brightpixel.com.my", source: "website" }] }),
      d,
    );
    expect(dm).toMatchObject({ name: "Aisyah Rahman", email: "aisyah@brightpixel.com.my", status: "verified", source: "website" });
    expect(calls).toEqual([]); // no credits spent
  });

  it("uses Serper only when the website named nobody, then stops at a verified Hunter email", async () => {
    const { d, calls } = deps({
      serper: async () => [{ name: "Daniel Lim", title: "Managing Director", linkedin: "https://www.linkedin.com/in/daniellim" }],
      hunterFinder: async (domain, name) => {
        expect([domain, name]).toEqual(["brightpixel.com.my", "Daniel Lim"]);
        return { email: "daniel@brightpixel.com.my", status: "valid", score: 97 };
      },
      snovFinder: async () => ({ email: "should-not@be.called", status: "valid" }),
    });
    const dm = await enrichAgency(agency(), d);
    expect(dm).toMatchObject({ name: "Daniel Lim", linkedin: "https://www.linkedin.com/in/daniellim", email: "daniel@brightpixel.com.my", status: "verified", source: "hunter" });
    expect(calls).toEqual(["serper", "hunterFinder"]);
  });

  it("continues to Snov.io after a non-verified Hunter result and keeps the better one", async () => {
    const { d, calls } = deps({
      hunterFinder: async () => ({ email: "jason@brightpixel.com.my", status: "accept_all" }),
      snovFinder: async () => ({ email: "jason.ong@brightpixel.com.my", status: "valid" }),
    });
    const dm = await enrichAgency(agency({ people: [{ name: "Jason Ong", title: "Head of Performance", source: "website" }] }), d);
    expect(calls).toEqual(["hunterFinder", "snovFinder"]);
    expect(dm).toMatchObject({ email: "jason.ong@brightpixel.com.my", status: "verified", source: "snov", name: "Jason Ong" });
  });

  it("uses Hunter Domain Search (filtered) when no name is known, and stores its pattern", async () => {
    const { d, calls } = deps({
      hunterDomain: async () => ({
        pattern: "{first}.{last}",
        people: [
          { email: "info@brightpixel.com.my", name: undefined, status: "valid" },
          { email: "mei.tan@brightpixel.com.my", name: "Mei Tan", title: "Marketing Director", status: "accept_all", score: 88 },
          { email: "aisyah.rahman@brightpixel.com.my", name: "Aisyah Rahman", title: "Founder", status: "valid" },
        ],
      }),
    });
    const dm = await enrichAgency(agency(), d);
    expect(calls).toEqual(["hunterDomain"]);
    expect(dm).toMatchObject({ name: "Aisyah Rahman", title: "Founder", email: "aisyah.rahman@brightpixel.com.my", status: "verified", pattern: "{first}.{last}" });
  });

  it("never guesses an email from a name and pattern; falls back to the best generic inbox", async () => {
    const guess = await enrichAgency(
      agency({ people: [{ name: "Aisyah Rahman", title: "CEO", source: "website" }], site: { pagesChecked: [], pattern: "{f}{last}" } }),
      deps().d,
    );
    expect(guess.email).toBeUndefined();
    expect(guess).toMatchObject({ status: "generic", genericEmail: "hello@brightpixel.com.my" });
    expect(JSON.stringify(guess)).not.toContain("arahman@");

    const generic = await enrichAgency(agency(), deps().d);
    expect(generic).toMatchObject({ email: undefined, status: "generic", genericEmail: "hello@brightpixel.com.my", linkedin: "https://www.linkedin.com/company/brightpixel" });

    const none = await enrichAgency(agency({ emails: [] }), deps().d);
    expect(none.status).toBe("none");
  });

  it("drops emails whose domain has no MX record", async () => {
    const { d } = deps({ mx: async () => false });
    const dm = await enrichAgency(agency({ emails: [], people: [{ name: "Aisyah Rahman", title: "CEO", source: "website" }], site: { pagesChecked: [], pattern: "{first}" } }), d);
    expect(dm.email).toBeUndefined();
    expect(dm.status).toBe("none");
  });

  it("maps provider verification statuses", () => {
    expect(mapProviderStatus("valid")).toBe("verified");
    expect(mapProviderStatus("accept_all")).toBe("likely");
    expect(mapProviderStatus("invalid")).toBeNull();
    expect(mapProviderStatus("not_valid")).toBeNull();
    expect(mapProviderStatus(undefined, 85)).toBe("likely");
    expect(mapProviderStatus(undefined, 40)).toBe("unverified_guess");
  });

  it("prefers hello@/contact@ over info@/admin@ for the generic email", () => {
    expect(
      bestGenericEmail(
        agency({
          emails: [
            { address: "admin@a.my", type: "same-domain", mxValid: true },
            { address: "contact@a.my", type: "same-domain", mxValid: true },
            { address: "aisyah@a.my", type: "same-domain", mxValid: true },
          ],
        }),
      ),
    ).toBe("contact@a.my");
  });
});

describe("Serper result parsing", () => {
  const json = {
    organic: [
      { title: "Aisyah Rahman - Founder & CEO - BrightPixel Digital | LinkedIn", link: "https://my.linkedin.com/in/aisyahrahman/", snippet: "Kuala Lumpur · Founder & CEO at BrightPixel Digital" },
      { title: "Jason Ong – BrightPixel Digital Sdn. Bhd. | LinkedIn", link: "https://www.linkedin.com/in/jasonong", snippet: "Head of Performance at BrightPixel Digital. Experience: …" },
      { title: "Ali Hassan - CEO - Other Agency | LinkedIn", link: "https://www.linkedin.com/in/alihassan", snippet: "CEO at Other Agency" },
      { title: "BrightPixel Digital | LinkedIn", link: "https://www.linkedin.com/company/brightpixel", snippet: "Company page" },
    ],
  };

  it("accepts only linkedin.com/in results that mention the agency", () => {
    expect(parseSerperResults(json, "BrightPixel Digital Sdn Bhd")).toEqual([
      { name: "Aisyah Rahman", title: "Founder & CEO", linkedin: "https://www.linkedin.com/in/aisyahrahman" },
      { name: "Jason Ong", title: "Head of Performance", linkedin: "https://www.linkedin.com/in/jasonong" },
    ]);
  });

  it("builds one quoted query per agency without legal suffixes", () => {
    expect(serperQuery("BrightPixel Digital Sdn. Bhd.")).toBe(
      `"BrightPixel Digital" (founder OR CEO OR "managing director" OR director) site:linkedin.com/in`,
    );
    expect(mentionsAgency("CEO at Brightpixel digital", "BrightPixel Digital Sdn Bhd")).toBe(true);
    expect(mentionsAgency("CEO at Digital Agency", "BrightPixel Digital Sdn Bhd")).toBe(false);
  });

  it("reads Snov.io results whatever the nesting", () => {
    expect(parseSnovEmails({ status: "completed", data: [{ result: [{ email: "A@b.my", smtp_status: "valid" }] }] })).toEqual([{ email: "a@b.my", status: "valid" }]);
  });
});

describe("credit ledger", () => {
  beforeEach(() => {
    process.env.HUNTER_API_KEY = "hk";
    process.env.HUNTER_MONTHLY_LIMIT = "2";
  });
  afterEach(() => {
    delete process.env.HUNTER_API_KEY;
    delete process.env.HUNTER_MONTHLY_LIMIT;
  });

  it("never lets usage go past the monthly limit, and refunds", async () => {
    const before = (await providerState("hunter")).used;
    process.env.HUNTER_MONTHLY_LIMIT = String(before + 2);
    expect(await reserveCredits("hunter")).toBe(true);
    expect(await reserveCredits("hunter")).toBe(true);
    expect(await reserveCredits("hunter")).toBe(false);
    expect((await providerState("hunter")).left).toBe(0);
    await refundCredits("hunter");
    expect((await providerState("hunter")).left).toBe(1);
    const states = await allProviderStates();
    expect(states.map((s) => s.provider)).toEqual(["hunter", "snov", "serper"]);
    expect(states.find((s) => s.provider === "snov")?.configured).toBe(false);
  });

  it("treats 401/402/403/429 and plan errors as fatal for the month", () => {
    for (const s of [401, 402, 403, 429]) expect(isFatalProviderError(s, "x")).toBe(true);
    expect(isFatalProviderError(400, "This feature is not available on your plan")).toBe(true);
    expect(isFatalProviderError(500, "Internal error")).toBe(false);
  });
});

describe("enrichment job with real provider calls (fetch mocked)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    for (const k of ["HUNTER_API_KEY", "SERPER_API_KEY", "SNOV_CLIENT_ID", "SNOV_CLIENT_SECRET", "GOOGLE_PLACES_API_KEY"]) delete process.env[k];
  });

  async function seedRun(places: Agency[]): Promise<Run> {
    const now = Date.now();
    const run: Run = {
      id: `enr${Math.random().toString(36).slice(2, 10)}`,
      createdAt: now,
      updatedAt: now,
      params: { center: DEFAULT_CENTER, radiusMiles: 10, keywords: ["x"], scanWebsites: true, skipPrevious: false, maxPages: 1, cellKm: 3 },
      demo: false,
      stage: "done",
      status: "done",
      requestsUsed: 0,
      requestsPlanned: 0,
      counts: { raw: 0, kept: places.length, droppedClosed: 0, droppedOutside: 0, droppedPrevious: 0, withWebsite: places.length, scanned: places.length, withEmail: 0, emails: 0 },
      progress: { tasksDone: 0, tasksTotal: 0, scanDone: 0, scanTotal: 0, mxDone: 0, mxTotal: 0 },
      log: [],
      cells: [],
      tasks: [],
      taskCursor: 0,
      scanQueue: [],
      scanCursor: 0,
      mxQueue: [],
      mxCursor: 0,
      mx: Object.fromEntries(places.map((p) => [new URL(p.website!).hostname.replace(/^www\./, ""), true])),
      seenIds: [],
    };
    await getStore().saveRun(run);
    await getStore().upsertPlaces(run.id, places);
    return run;
  }

  it("marks a provider unavailable on 429, keeps going, caches lookups and orders by lead score", async () => {
    process.env.HUNTER_API_KEY = "hk";
    process.env.SERPER_API_KEY = "sk";
    process.env.HUNTER_MONTHLY_LIMIT = "1000";
    process.env.SERPER_MONTHLY_LIMIT = "1000";
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        urls.push(url);
        if (url.startsWith("https://google.serper.dev")) {
          return new Response(JSON.stringify({ message: "Not enough credits" }), { status: 429, headers: { "content-type": "application/json" } });
        }
        if (url.includes("api.hunter.io/v2/email-finder")) {
          const u = new URL(url);
          return new Response(
            JSON.stringify({ data: { email: `${u.searchParams.get("first_name")}@${u.searchParams.get("domain")}`, score: 95, verification: { status: "valid" } } }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (url.includes("api.hunter.io/v2/domain-search")) {
          return new Response(JSON.stringify({ data: { pattern: "{first}", emails: [] } }), { status: 200, headers: { "content-type": "application/json" } });
        }
        throw new Error(`unexpected fetch ${url} ${init?.method ?? ""}`);
      }),
    );

    const low = agency({ placeId: "low", name: "Low Score Ads", website: "https://low.my/", reviewCount: 2, rating: 3, distanceKm: 9, emails: [] });
    const named = agency({ placeId: "named", name: "Named Agency", website: "https://named.my/", people: [{ name: "Aisyah Rahman", title: "CEO", source: "website" }], emails: [] });
    const anon = agency({ placeId: "anon", name: "Anon Agency", website: "https://anon.my/", emails: [] });
    const run = await seedRun([low, named, anon]);

    const started = await startJob(run.id, "enrich", { limit: 2 });
    expect(started.job?.total).toBe(2);

    let r = await stepRun(run.id);
    while (r.run.job?.status === "running") r = await stepRun(run.id);
    expect(r.run.job?.status).toBe("done");

    const places = Object.fromEntries((await getStore().getPlaces(run.id)).map((p) => [p.placeId, p]));
    expect(places.low.dm).toBeUndefined(); // not in the top 2
    expect(places.named.dm).toMatchObject({ email: "aisyah@named.my", status: "verified", source: "hunter" });
    expect(places.anon.dm?.status).toBe("none");
    expect((await providerState("serper")).unavailable?.reason).toMatch(/429/);
    expect(r.run.job?.stats.credits.hunter).toBe(1); // domain search with no results was refunded

    // Second run of the same agencies: everything comes from the cache — no new provider calls.
    const before = urls.length;
    const run2 = await seedRun([named, anon]);
    await startJob(run2.id, "enrich", { limit: 5 });
    let r2 = await stepRun(run2.id);
    while (r2.run.job?.status === "running") r2 = await stepRun(run2.id);
    expect(urls.length).toBe(before);
    expect(r2.run.job?.stats.verified).toBe(1);
  });
});
