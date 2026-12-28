import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/crawler/mx", () => ({ checkMx: async () => true }));
import { flagAgencyDuplicates, loadAgencyIndex } from "@/lib/jobs/agency-index";
import { buildLeads, leadStatus } from "@/lib/jobs/export";
import { evaluateJob, type RawJob } from "@/lib/jobs/filter";
import { applyEnrichment, companyLabel, groupCompanies, labelCompany } from "@/lib/jobs/group";
import { mapJSearchJob } from "@/lib/jobs/jsearch";
import { createJobRun, enrichJobCompany, reprocessJobRun, stepJobRun } from "@/lib/jobs/pipeline";
import {
  bigBrandSignal,
  isJobBoard,
  isRealPersonName,
  languageCheck,
  parseSalaryString,
  roleCheck,
  titleProblem,
  tokenMatch,
  validateEnrichment,
  websiteMatch,
} from "@/lib/jobs/quality";
import { getJobRun, getProfile, saveJobRun, saveProfile } from "@/lib/jobs/store";
import { AGENCY_DUPLICATE_FLAG, BIG_BRANDS_V2, DEFAULT_PROFILE, type CompanyEnrichment, type JobCompany, type JobPosting } from "@/lib/jobs/types";
import { getStore } from "@/lib/storage";
import type { Agency } from "@/lib/types";

const P = DEFAULT_PROFILE;
const q = { q: "digital marketing in Kuala Lumpur", remote: false };
const raw = (over: Partial<RawJob> = {}): RawJob => ({
  job_id: "j1",
  job_title: "Digital Marketing Executive",
  employer_name: "Kopi Labs Sdn Bhd",
  job_city: "Kuala Lumpur",
  job_country: "MY",
  job_description: "Run Meta Ads and Google Ads campaigns, SEO and HubSpot automation.",
  job_employment_type: "FULLTIME",
  job_posted_at_datetime_utc: new Date().toISOString(),
  ...over,
});
const reason = (r: RawJob) => {
  const o = evaluateJob(r, P, q);
  return "filtered" in o ? o.filtered.reason : null;
};
const posting = (employer: string, over: Partial<JobPosting> = {}): JobPosting => ({
  jobId: employer,
  title: "Digital Marketing Executive",
  employer,
  isRemote: false,
  workSetup: "onsite",
  description: "",
  score: 50,
  query: "q",
  ...over,
});

describe("Role filter", () => {
  it.each([
    "Marketing Intern",
    "Digital Marketing Internship (3 months)",
    "Marketing Automation Engineer",
    "Growth Developer",
    "Software Marketing Manager",
    "QA Lead — Martech",
    "Sales Trainer",
    "Procurement Executive",
    "Sourcing Specialist",
    "Finance & Marketing Analyst",
    "Investment Marketing Manager",
    "Key Account Manager (Sales)",
    "Foodservice Marketing Manager",
    "Cloud Marketing Specialist",
  ])("removes %s with a reason", (title) => {
    expect(roleCheck(title)).toMatch(/^Role not a fit/);
    expect(reason(raw({ job_title: title }))).toMatch(/^Role not a fit/);
  });

  it.each(["Digital Marketing Executive", "Performance Marketing Manager", "Social Media Specialist", "Quality-focused Growth Manager", "Account Manager"])(
    "keeps %s",
    (title) => {
      expect(roleCheck(title)).toBeNull();
    },
  );

  it("removes jobs that require another language, keeps 'an advantage'", () => {
    expect(reason(raw({ job_description: "Requirements: Fluent in Mandarin to liaise with clients." }))).toBe("Requires Mandarin");
    expect(reason(raw({ job_description: "Native Japanese speaker." }))).toBe("Requires Japanese");
    expect(reason(raw({ job_description: "Chinese speaker preferred? No — Chinese speaker required." }))).toBe("Requires Chinese");
    expect(reason(raw({ job_description: "Must be able to speak Thai and English." }))).toBe("Requires Thai");
    expect(reason(raw({ job_description: "Proficiency in Korean (written and spoken)." }))).toBe("Requires Korean");
    expect(reason(raw({ job_description: "Cantonese speaking." }))).toBe("Requires Cantonese");
    expect(reason(raw({ job_description: "Fluent Vietnamese." }))).toBe("Requires Vietnamese");
    expect(reason(raw({ job_description: "Native Bahasa Indonesia speaker." }))).toBe("Requires Bahasa Indonesia");
    expect(reason(raw({ job_title: "Digital Marketing Executive (Mandarin Speaker)" }))).toBe("Requires Mandarin (in title)");
    expect(languageCheck("Digital Marketing Executive", "Mandarin is an advantage. Fluent English required.")).toBeNull();
    expect(languageCheck("Digital Marketing Executive", "We serve clients in Japan and Thailand.")).toBeNull();
    expect(languageCheck("Digital Marketing Executive", "Must have run Chinese New Year and Raya campaigns.")).toBeNull();
    expect(languageCheck("Digital Marketing Executive", "Our client is a Korean skincare brand; experience is required.")).toBeNull();
    expect(languageCheck("Digital Marketing Executive", "Mandarin and English are required.")).toBe("Requires Mandarin");
    expect(languageCheck("Digital Marketing Executive", "Able to communicate in Cantonese with clients.")).toBe("Requires Cantonese");
  });
});

describe("Salary text", () => {
  it("parses JSearch salary strings into monthly min / max", () => {
    expect(parseSalaryString("RM 4,000-5,000 a month")).toMatchObject({ min: 4000, max: 5000, currency: "MYR", period: "month" });
    expect(parseSalaryString("MYR 60K a year")).toMatchObject({ min: 5000, max: undefined, currency: "MYR", period: "year" });
    expect(parseSalaryString("RM 48K–72K a year")).toMatchObject({ min: 4000, max: 6000 });
    expect(parseSalaryString("RM 2,500 per month")).toMatchObject({ min: 2500 });
    expect(parseSalaryString("RM 20 an hour")).toMatchObject({ min: 3520, period: "hour" });
    expect(parseSalaryString("SGD 5,000 a month")?.currency).toBe("other");
    expect(parseSalaryString("Competitive")).toBeNull();
    expect(parseSalaryString(undefined)).toBeNull();
  });

  it("uses job_salary_string in the RM 3,000 filter and the Salary column", () => {
    expect(reason(raw({ job_salary_string: "RM 2,000-2,500 a month" }))).toMatch(/^Pay below RM 3,000 \(≈ RM 2,500\/month\)/);
    const o = evaluateJob(raw({ job_salary_string: "RM 4,000-5,000 a month" }), P, q);
    expect("kept" in o && o.kept).toMatchObject({ salaryMin: 4000, salaryMax: 5000, salaryMonthly: 5000, salaryText: "RM 4,000-5,000 a month" });
    expect(reason(raw({ job_salary_string: "SGD 2,000 a month" }))).toBeNull(); // not RM: not filtered on pay
  });

  it("maps job_salary_string from the JSearch response", () => {
    expect(mapJSearchJob({ job_id: "x", job_salary_string: "MYR 60K a year" })?.job_salary_string).toBe("MYR 60K a year");
  });
});

describe("Big brands and job boards", () => {
  it("has every brand from the list", () => {
    for (const b of [
      "WPP",
      "Omnicom",
      "Accenture",
      "EY",
      "Deloitte",
      "PwC",
      "KPMG",
      "Nestle",
      "Mercedes-Benz",
      "Honeywell",
      "ABB",
      "Cognizant",
      "Tata Consultancy Services",
      "Allianz",
      "Great Eastern",
      "Gamuda",
      "IOI",
      "Delivery Hero",
      "foodpanda",
      "Touch 'n Go",
      "U Mobile",
      "Henkel",
      "Sandoz",
      "Capco",
      "Carousell",
      "Reckitt",
      "Concentrix",
      "Donaldson",
      "Coda",
      "Exinity",
      "Taylor's",
      "Anta",
      "Lazada",
      "Shopee",
      "Grab",
      "Maybank",
      "CIMB",
    ]) {
      expect(DEFAULT_PROFILE.bigBrands).toContain(b);
    }
  });

  it.each([
    "Accenture Solutions Sdn Bhd",
    "EY",
    "Ernst & Young PLT",
    "PwC Malaysia",
    "Nestlé Products Sdn Bhd",
    "Mercedes-Benz Malaysia",
    "TNG Digital (Touch 'n Go)",
    "Taylor's University",
    "IOI Properties Group",
    "Coda Payments",
    "U Mobile Sdn Bhd",
    "Great Eastern Life Assurance (Malaysia) Berhad",
    "Tata Consultancy Services Malaysia",
  ])("labels %s as Big brand", (name) => {
    expect(companyLabel(name, [], DEFAULT_PROFILE.bigBrands)).toBe("Big brand");
  });

  it.each(["Keyway Digital", "Honey Bee Studio", "Codalab Creative", "Abbey Media", "Grabbit Agency", "Kopi Labs"])(
    "does not mistake %s for a big brand",
    (name) => {
      expect(companyLabel(name, [], DEFAULT_PROFILE.bigBrands)).toBe("SME");
    },
  );

  it("labels multinationals / 500+ staff / Berhad from signals", () => {
    expect(bigBrandSignal("Sunway Berhad", "")).toMatch(/Berhad/);
    expect(bigBrandSignal("Acme Sdn Bhd", "")).toBeNull();
    expect(bigBrandSignal("Acme", "We are a multinational FMCG company.")).toMatch(/multinational/);
    expect(bigBrandSignal("Acme", "With over 2,000 employees across Asia")).toMatch(/2,000\+ staff/);
    expect(bigBrandSignal("Acme", "Present in 40 countries")).toMatch(/40 countries/);
    expect(bigBrandSignal("Acme", "A team of 25 people")).toBeNull();
    const o = evaluateJob(raw({ employer_name: "Acme Foods", job_description: "Acme is a Fortune 500 company. Run Meta Ads." }), P, q);
    const kept = "kept" in o ? o.kept : null;
    expect(labelCompany("Acme Foods", [kept!], P.bigBrands)).toMatchObject({ label: "Big brand" });
  });

  it.each(["foundit", "foundit (Monster)", "JobStreet Malaysia", "Jobstore", "Maukerja", "Hiredly"])("labels %s as a job board (never enriched)", (name) => {
    expect(isJobBoard(name)).toBe(true);
    expect(companyLabel(name, [], P.bigBrands)).toBe("Job board");
  });

  it("merges the new brands into an older saved profile once, keeping your own edits", async () => {
    await getStore().setJson("jobs:profile", { ...DEFAULT_PROFILE, bigBrands: ["Shopee", "My Own Brand"], brandsVersion: undefined });
    const p = await getProfile();
    expect(p.bigBrands).toContain("My Own Brand");
    expect(p.bigBrands).toContain("Accenture");
    p.bigBrands = p.bigBrands.filter((b) => b !== "Accenture");
    await saveProfile(p);
    expect((await getProfile()).bigBrands).not.toContain("Accenture");
    expect(BIG_BRANDS_V2.length).toBeGreaterThan(30);
  });
});

describe("Enrichment matching", () => {
  it("accepts a website only when it matches the name or is the employer website", () => {
    expect(websiteMatch("Kopi Labs", "https://www.kopilabs.com.my", undefined)).toMatchObject({ ok: true, confidence: "High" });
    expect(websiteMatch("Kopi Labs Sdn Bhd", "https://kopi-labs.my/about", undefined).ok).toBe(true);
    expect(websiteMatch("Kopi Labs", "https://www.brewhouse.my", undefined).ok).toBe(false);
    expect(websiteMatch("Kopi Labs", "https://www.brewhouse.my", "https://brewhouse.my")).toMatchObject({ ok: true, confidence: "High" });
    expect(websiteMatch("Kopi Labs", "https://www.brewhouse.my", undefined, "Kopi Labs | Coffee tech")).toMatchObject({ ok: true, confidence: "Medium" });
    expect(websiteMatch("Bright Star Media", "https://bsm.com.my", undefined)).toMatchObject({ ok: true, confidence: "Medium" });
    expect(websiteMatch("Kopi Labs", "https://www.jobstreet.com.my/companies/kopi-labs", "https://www.jobstreet.com.my").ok).toBe(false);
    expect(websiteMatch("Kopi Labs", "https://linkedin.com/company/kopilabs", undefined).ok).toBe(false);
    expect(tokenMatch("Kopi Labs (M) Sdn. Bhd.", "kopilabs")).toBe(1);
  });

  it("rejects placeholder names and non-hiring titles", () => {
    for (const n of [
      "John Doe",
      "Job Opportunities",
      "Southeast Asia",
      "Learning Programs",
      "Talent Acquisition",
      "Nadia",
      "HR Team",
      "Marketing Department",
      "",
    ])
      expect(isRealPersonName(n)).toBe(false);
    for (const n of ["Nadia Hamzah", "Lim Wei Ling", "Siti Nur Aisyah", "Jean-Luc O'Neil"]) expect(isRealPersonName(n)).toBe(true);
    expect(titleProblem("Head of Investor Relations", "Kopi Labs")).toMatch(/not a hiring role/);
    expect(titleProblem("PR Manager", "Kopi Labs")).toMatch(/not a hiring role/);
    expect(titleProblem("President, Global Group", "Kopi Labs")).toMatch(/global/);
    expect(titleProblem("Marketing Manager at Unilever", "Kopi Labs")).toMatch(/another company/);
    expect(titleProblem("Marketing Manager at Kopi Labs", "Kopi Labs")).toBeNull();
    expect(titleProblem("Head of Marketing", "Kopi Labs")).toBeNull();
  });

  const enrich = (over: Partial<CompanyEnrichment["found"]> = {}): CompanyEnrichment => ({
    at: 1,
    emails: [],
    notes: [],
    found: { website: "https://kopilabs.my", emails: ["careers@kopilabs.my", "sales@otherco.com", "kopilabs.hq@gmail.com"], ...over },
  });

  it("keeps only same-domain emails (free-mail only if on the site) and real decision makers", () => {
    const v = validateEnrichment(
      "Kopi Labs",
      enrich({ person: { name: "Nadia Hamzah", title: "Head of Marketing", email: "nadia@kopilabs.my", status: "verified", source: "website" } }),
      undefined,
    );
    expect(v.confidence).toBe("High");
    expect(v.enrich.emails).toEqual(["nadia@kopilabs.my", "careers@kopilabs.my", "kopilabs.hq@gmail.com"]);
    expect(v.enrich.inbox).toBe("careers@kopilabs.my");
    expect(v.enrich.person?.name).toBe("Nadia Hamzah");

    const wrong = validateEnrichment(
      "Kopi Labs",
      enrich({ person: { name: "Lim Wei", title: "Head of Marketing", email: "lim@otherco.com", status: "verified", source: "hunter" } }),
      undefined,
    );
    expect(wrong.enrich.person).toBeUndefined();
    expect(wrong.enrich.checks?.join(" ")).toMatch(/not on the company domain/);

    const fake = validateEnrichment(
      "Kopi Labs",
      enrich({ person: { name: "John Doe", email: "john@kopilabs.my", status: "verified", source: "hunter" } }),
      undefined,
    );
    expect(fake.enrich.person).toBeUndefined();

    const ir = validateEnrichment(
      "Kopi Labs",
      enrich({ person: { name: "Amy Tan", title: "Investor Relations Manager", email: "amy@kopilabs.my", status: "verified", source: "hunter" } }),
      undefined,
    );
    expect(ir.enrich.person).toBeUndefined();
  });

  it("drops everything when the website is someone else's: Low confidence, needs check, Job C, Hold", () => {
    const e = enrich({
      website: "https://brewhouse.my",
      emails: ["hello@brewhouse.my"],
      person: { name: "Amy Tan", title: "CEO", email: "amy@brewhouse.my", status: "verified", source: "hunter" },
      phone: "+60 3-1111 2222",
      placeName: "Brewhouse Cafe",
    });
    const v = validateEnrichment("Kopi Labs", e, undefined);
    expect(v).toMatchObject({ confidence: "Low", needsCheck: true });
    expect(v.enrich.website).toBeUndefined();
    expect(v.enrich.emails).toEqual([]);
    expect(v.enrich.person).toBeUndefined();
    expect(v.enrich.phone).toBeUndefined();
    const base: JobCompany = {
      id: "kopilabs",
      name: "Kopi Labs",
      label: "Recruiter",
      topJob: posting("Kopi Labs"),
      otherRoles: 0,
      jobIds: ["x"],
      score: 50,
      tier: "Not enriched",
    };
    const c = applyEnrichment(base, e, undefined);
    expect(c).toMatchObject({ tier: "Job C", confidence: "Low", needsCheck: true });
    expect(leadStatus(c)).toBe("Hold");
  });

  it("re-checks old enrichment (no 'found' block) when regrouping", () => {
    const old: CompanyEnrichment = {
      at: 1,
      website: "https://brewhouse.my",
      emails: ["amy@brewhouse.my"],
      person: { name: "Amy Tan", email: "amy@brewhouse.my", status: "verified", source: "hunter" },
      notes: [],
    };
    const prev: JobCompany[] = [
      {
        id: "kopilabs",
        name: "Kopi Labs",
        label: "SME",
        topJob: posting("Kopi Labs"),
        otherRoles: 0,
        jobIds: ["Kopi Labs"],
        score: 50,
        enrich: old,
        tier: "Job A",
      },
    ];
    const [c] = groupCompanies([posting("Kopi Labs")], P.bigBrands, prev);
    expect(c).toMatchObject({ tier: "Job C", confidence: "Low", needsCheck: true });
    expect(c.enrich?.found?.website).toBe("https://brewhouse.my"); // original kept for later re-checks
  });
});

describe("Agency outreach dedupe", () => {
  it("flags companies whose domain or email is already in Agency Finder data", async () => {
    const store = getStore();
    const runId = "agency-run-1";
    await store.saveRun({ id: runId, createdAt: Date.now(), updatedAt: Date.now(), status: "done", params: {} } as never);
    await store.upsertPlaces(runId, [
      {
        placeId: "p1",
        name: "Kopi Labs",
        website: "https://www.kopilabs.my",
        emails: [{ address: "hello@kopilabs.my", type: "generic", mxValid: true }],
      } as unknown as Agency,
    ]);
    const idx = await loadAgencyIndex(true);
    expect(idx.domains.has("kopilabs.my")).toBe(true);
    const mk = (id: string, website: string, emails: string[]): JobCompany => ({
      id,
      name: id,
      label: "SME",
      topJob: posting(id),
      otherRoles: 0,
      jobIds: [id],
      score: 50,
      tier: "Job A",
      confidence: "High",
      enrich: { at: 1, website, emails, notes: [], person: { name: "Nadia Hamzah", email: emails[0], status: "verified", source: "website" } },
    });
    const companies = [mk("kopilabs", "https://kopilabs.my", ["nadia@kopilabs.my"]), mk("brew", "https://brew.my", ["a@brew.my"])];
    expect(flagAgencyDuplicates(companies, idx)).toBe(1);
    expect(companies[0].flags).toEqual([AGENCY_DUPLICATE_FLAG]);
    const leads = buildLeads({ companies } as never);
    expect(leads.find((l) => l.agency === "kopilabs")?.status).toBe("Hold");
    expect(leads.find((l) => l.agency === "brew")?.status).toBe("Active");
  });
});

describe("Re-process with the new rules (no new requests)", () => {
  let jsearchCalls = 0;
  const JOBS: RawJob[] = [
    raw({ job_id: "a", employer_name: "Kopi Labs Sdn Bhd", employer_website: "https://kopilabs-qa.my" }),
    raw({ job_id: "b", job_title: "Marketing Intern", employer_name: "Intern Co" }),
    raw({ job_id: "c", employer_name: "Accenture Solutions Sdn Bhd" }),
    raw({ job_id: "d", employer_name: "foundit (Monster)" }),
    raw({ job_id: "e", employer_name: "Mandarin Co", job_description: "Fluent in Mandarin is required." }),
    raw({ job_id: "f", employer_name: "Low Pay Co", job_salary_string: "RM 2,000-2,500 a month" }),
    raw({ job_id: "g", employer_name: "Brew Studio" }),
  ];
  const SITES: Record<string, string> = {
    "https://kopilabs-qa.my/": `<html><head><title>Kopi Labs</title></head><body>careers@kopilabs-qa.my <p>Nadia Hamzah, Head of Marketing nadia@kopilabs-qa.my</p></body></html>`,
  };
  beforeEach(async () => {
    jsearchCalls = 0;
    process.env.JSEARCH_API_KEY = "test-key";
    await saveProfile(DEFAULT_PROFILE);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = new URL(String(input));
        if (url.hostname === "jsearch.p.rapidapi.com") {
          jsearchCalls++;
          return Response.json({ status: "OK", request_id: "x", parameters: {}, data: JOBS });
        }
        const page = SITES[`${url.origin}${url.pathname}`];
        if (page) return new Response(page, { status: 200, headers: { "content-type": "text/html" } });
        return new Response("not found", { status: 404, headers: { "content-type": "text/html" } });
      }),
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.JSEARCH_API_KEY;
  });

  it("applies role / language / salary / brand / job-board rules and re-checks old enrichment, reporting what changed", async () => {
    const run = await createJobRun({ keywords: ["digital marketing"], remoteQueries: [], datePosted: "month" });
    while ((await stepJobRun(run.id)).status === "running");
    expect(jsearchCalls).toBe(1);
    const fresh = (await getJobRun(run.id))!;
    const names = fresh.companies.map((c) => `${c.name}:${c.label}`);
    expect(names).toEqual(expect.arrayContaining(["Kopi Labs:SME", "Accenture Solutions:Big brand", "foundit (Monster):Job board", "Brew Studio:SME"]));
    expect(fresh.companies.map((c) => c.name)).not.toEqual(expect.arrayContaining(["Intern Co", "Mandarin Co", "Low Pay Co"]));
    const reasons = fresh.filtered.map((f) => f.reason);
    expect(reasons).toEqual(expect.arrayContaining(['Role not a fit ("Intern" in title)', "Requires Mandarin"]));
    expect(reasons.some((r) => r.startsWith("Pay below RM 3,000"))).toBe(true);

    // Job boards are never enriched.
    const board = fresh.companies.find((c) => c.label === "Job board")!;
    await expect(enrichJobCompany(run.id, board.id)).rejects.toThrow(/job board/);

    const kopi = await enrichJobCompany(run.id, fresh.companies.find((c) => c.name === "Kopi Labs")!.id);
    expect(kopi).toMatchObject({ tier: "Job A", confidence: "High" });
    expect(kopi.enrich?.person?.email).toBe("nadia@kopilabs-qa.my");

    // Simulate an old, wrong enrichment saved before the new rules (wrong-company email).
    const stored = (await getJobRun(run.id))!;
    const brew = stored.companies.find((c) => c.name === "Brew Studio")!;
    brew.enrich = {
      at: 1,
      website: "https://www.someotherfirm.com",
      emails: ["ceo@someotherfirm.com"],
      person: { name: "Job Opportunities", email: "ceo@someotherfirm.com", status: "verified", source: "hunter" },
      notes: [],
    };
    brew.tier = "Job A";
    brew.confidence = undefined;
    await saveJobRun(stored);

    const before = jsearchCalls;
    const r = await reprocessJobRun(run.id);
    expect(jsearchCalls).toBe(before); // no new requests
    const s = r.lastReprocess!;
    expect(s.responses).toBe(1);
    expect(s.changed).toBe(1);
    expect(s.examples[0]).toMatch(/^Brew Studio: tier Job A → Job C, contact ceo@someotherfirm.com dropped, Low confidence/);
    expect(s.after.tiers["Job A"]).toBe(1);
    expect(s.after.tiers["Job C"]).toBe(1);
    expect(r.companies.find((c) => c.name === "Brew Studio")).toMatchObject({ tier: "Job C", needsCheck: true });
    expect(r.companies.find((c) => c.name === "Kopi Labs")).toMatchObject({ tier: "Job A", confidence: "High" });
    const leads = buildLeads(r);
    expect(leads.map((l) => l.email)).toEqual(["nadia@kopilabs-qa.my"]);
  });

  it("falls back to the stored jobs when the saved responses have expired", async () => {
    const run = await createJobRun({ keywords: ["digital marketing"], remoteQueries: [], datePosted: "month" });
    while ((await stepJobRun(run.id)).status === "running");
    const stored = (await getJobRun(run.id))!;
    // A job kept under the old rules that the new title rule removes.
    stored.postings.push(posting("Old Rules Co", { jobId: "z", title: "Cloud Marketing Engineer" }));
    stored.companies = groupCompanies(stored.postings, P.bigBrands, stored.companies);
    stored.rawSaved = [];
    await saveJobRun(stored);
    const r = await reprocessJobRun(run.id);
    expect(r.lastReprocess).toMatchObject({ responses: 0, removed: 1 });
    expect(r.filtered.find((f) => f.jobId === "z")?.reason).toMatch(/^Role not a fit/);
  });
});
