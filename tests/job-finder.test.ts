import ExcelJS from "exceljs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/crawler/mx", () => ({ checkMx: async () => true }));
import { buildEmailsCsv, buildJobsXlsx, buildLeads, LEAD_COLUMNS, personalLine } from "@/lib/jobs/export";
import { evaluateJob, locationCheck, monthlySalary, relevanceCheck, scoreJob, type RawJob } from "@/lib/jobs/filter";
import { cleanCompanyName, companyKey, companyLabel, companyTier, groupCompanies, jobEmailRank, rankJobEmails } from "@/lib/jobs/group";
import { buildJSearchUrl, describeJSearchResponse, jsearchUsage, parseJSearchResponse } from "@/lib/jobs/jsearch";
import { createJobRun, enrichJobCompany, reprocessJobRun, stepJobRun } from "@/lib/jobs/pipeline";
import { getJobRun, getProfile, saveProfile } from "@/lib/jobs/store";
import { DEFAULT_PROFILE, buildQueries, type JobPosting } from "@/lib/jobs/types";

const P = DEFAULT_PROFILE;
const q = { q: "performance marketing in Kuala Lumpur", remote: false };
const raw = (over: Partial<RawJob> = {}): RawJob => ({
  job_id: "j1",
  job_title: "Performance Marketing Manager",
  employer_name: "Kopi Labs Sdn Bhd",
  job_city: "Kuala Lumpur",
  job_state: "Federal Territory of Kuala Lumpur",
  job_country: "MY",
  job_description: "Run Meta Ads and Google Ads, HubSpot CRM automation and lead generation funnels.",
  job_employment_type: "FULLTIME",
  job_posted_at_datetime_utc: new Date().toISOString(),
  ...over,
});
const reason = (r: RawJob, query = q) => {
  const o = evaluateJob(r, P, query);
  return "filtered" in o ? o.filtered.reason : null;
};

describe("Job Finder filters", () => {
  it("converts salaries to monthly", () => {
    expect(monthlySalary(25, "HOUR")).toBe(4400);
    expect(monthlySalary(60000, "YEAR")).toBe(5000);
    expect(monthlySalary(200, "DAY")).toBe(4400);
    expect(monthlySalary(4000, "MONTH")).toBe(4000);
  });

  it("keeps jobs in the area or remote in Malaysia, removes the rest with a reason", () => {
    expect(locationCheck(raw(), P.areas, false).ok).toBe(true);
    expect(locationCheck(raw({ job_city: "Petaling Jaya", job_state: "Selangor" }), P.areas, false).ok).toBe(true);
    expect(locationCheck(raw({ job_city: "Mont Kiara", job_state: "" }), P.areas, false).ok).toBe(true);
    expect(locationCheck(raw({ job_city: null, job_state: null, job_location: "Malaysia", job_is_remote: true }), P.areas, true).ok).toBe(true);
    expect(reason(raw({ job_city: "George Town", job_state: "Penang" }))).toBe("Outside area (George Town, Penang)");
    expect(reason(raw({ job_city: "Singapore", job_state: null, job_country: "SG", job_is_remote: true }))).toMatch(/^Outside area/);
  });

  it("removes pay below RM 3,000 a month (max salary, else min), keeps jobs with no salary", () => {
    expect(reason(raw({ job_min_salary: 2000, job_max_salary: 2800, job_salary_period: "MONTH" }))).toBe("Pay below RM 3,000 (≈ RM 2,800/month)");
    expect(reason(raw({ job_min_salary: 30000, job_salary_period: "YEAR" }))).toMatch(/≈ RM 2,500\/month/);
    expect(reason(raw({ job_min_salary: 2500, job_max_salary: 3500, job_salary_period: "MONTH" }))).toBeNull();
    expect(reason(raw({ job_min_salary: 20, job_salary_period: "HOUR" }))).toBeNull(); // 3,520
    expect(reason(raw())).toBeNull();
  });

  it("keeps Project/Account Manager only with a digital context; removes construction, property and banking roles", () => {
    expect(relevanceCheck("Project Manager", "Deliver projects on time.")).toMatch(/no digital or marketing context/);
    expect(relevanceCheck("Project Manager", "Manage our IT systems rollout.")).toBeNull();
    expect(relevanceCheck("Account Manager", "Handle agency clients' advertising campaigns.")).toBeNull();
    expect(relevanceCheck("Project Manager (Construction)", "digital tools")).toMatch(/Not a marketing role/);
    expect(relevanceCheck("Property Marketing Executive", "")).toBeNull(); // marketing in the title wins
    expect(relevanceCheck("Relationship Manager, Banking", "")).toMatch(/Not a marketing role/);
    expect(relevanceCheck("Process Automation Engineer", "")).toBeNull();
    expect(reason(raw({ job_employment_type: "INTERN" }))).toBe("Internship not in your job types");
  });

  it("scores title match, skills, recency and salary (0–100)", () => {
    const now = Date.now();
    const top = scoreJob({ title: "Performance Marketing Manager", descriptionFull: "Meta Ads, Google Ads, HubSpot CRM, Zapier automation, lead generation", postedAt: new Date(now).toISOString(), salaryMonthly: 7000 }, P.targetTitles, now);
    expect(top).toBe(100);
    const weak = scoreJob({ title: "Sales Executive", descriptionFull: "Sell things", postedAt: new Date(now - 30 * 86400_000).toISOString() }, P.targetTitles, now);
    expect(weak).toBe(0);
    const mid = scoreJob({ title: "Digital Marketing Executive", descriptionFull: "Google Ads", postedAt: new Date(now - 5 * 86400_000).toISOString() }, P.targetTitles, now);
    expect(mid).toBeGreaterThan(weak);
    expect(mid).toBeLessThan(top);
  });
});

describe("JSearch request and response", () => {
  it("builds exactly the playground request", () => {
    const u = buildJSearchUrl({ query: "digital marketing executive in Kuala Lumpur", datePosted: "month", remote: false }, "https://jsearch.p.rapidapi.com");
    expect(u.origin + u.pathname).toBe("https://jsearch.p.rapidapi.com/search-v2");
    expect(Object.fromEntries(u.searchParams)).toEqual({ query: "digital marketing executive in Kuala Lumpur", num_pages: "1", country: "my", date_posted: "month" });
    expect(u.toString()).toBe("https://jsearch.p.rapidapi.com/search-v2?query=digital%20marketing%20executive%20in%20Kuala%20Lumpur&num_pages=1&country=my&date_posted=month");
  });

  it("sends employment_types only when chosen, and work_from_home only for remote searches", () => {
    const base = { query: "q", datePosted: "week" as const };
    expect(buildJSearchUrl({ ...base, remote: false, employmentTypes: [] }).searchParams.has("employment_types")).toBe(false);
    expect(buildJSearchUrl({ ...base, remote: false, employmentTypes: ["any", ""] }).searchParams.has("employment_types")).toBe(false);
    expect(buildJSearchUrl({ ...base, remote: false, employmentTypes: ["FULLTIME", "contractor"] }).searchParams.get("employment_types")).toBe("FULLTIME,CONTRACTOR");
    expect(buildJSearchUrl({ query: "a & b/c", datePosted: "today", remote: true }, "https://h").search).toBe("?query=a%20%26%20b%2Fc&num_pages=1&country=my&date_posted=today&work_from_home=true");
    expect(buildJSearchUrl({ ...base, remote: false }).searchParams.has("work_from_home")).toBe(false);
    expect(buildJSearchUrl({ ...base, remote: true }).searchParams.get("work_from_home")).toBe("true");
  });

  it("maps v5 / alternative field names and leaves missing fields empty", () => {
    const alt = parseJSearchResponse(200, {
      status: "OK",
      data: [
        {
          id: "v5-1",
          title: "Growth Manager",
          company_name: "Kopi Labs",
          company_website: "https://kopi.my",
          city: "Kuala Lumpur",
          state: "Federal Territory of Kuala Lumpur",
          country: "MY",
          is_remote: false,
          posted_at_timestamp: 1798000000,
          employment_types: ["FULLTIME", "CONTRACTOR"],
          min_salary: "5,000",
          salary_period: "MONTH",
          apply_options: [{ publisher: "JobStreet", apply_link: "https://jobstreet/1" }],
          description: "Meta Ads",
        },
        { job_id: "bare" },
      ],
    });
    expect(alt.ok && alt.jobs[0]).toMatchObject({
      job_id: "v5-1",
      job_title: "Growth Manager",
      employer_name: "Kopi Labs",
      employer_website: "https://kopi.my",
      job_city: "Kuala Lumpur",
      job_country: "MY",
      job_is_remote: false,
      job_posted_at_datetime_utc: new Date(1798000000 * 1000).toISOString(),
      job_employment_type: "FULLTIME",
      job_min_salary: 5000,
      job_salary_period: "MONTH",
      job_apply_link: "https://jobstreet/1",
      job_publisher: "JobStreet",
      job_description: "Meta Ads",
    });
    expect(alt.ok && alt.jobs[1]).toMatchObject({ job_id: "bare", job_title: undefined, employer_name: undefined, job_city: null, job_min_salary: null });
    expect(evaluateJob(alt.ok ? alt.jobs[1] : raw(), P, q)).toBeTruthy(); // a near-empty job doesn't crash the filter
  });

  it("parses json.data and reports bad responses as errors, never 0 jobs", () => {
    const ok = parseJSearchResponse(200, { status: "OK", request_id: "r", parameters: {}, data: [{ job_id: "a", job_title: "T", job_min_salary: "4000", extra: 1 }] });
    expect(ok).toEqual({ ok: true, jobs: [expect.objectContaining({ job_id: "a", job_title: "T", job_min_salary: 4000 })] });
    expect(parseJSearchResponse(200, { status: "OK", data: [] })).toEqual({ ok: true, jobs: [] });
    expect(parseJSearchResponse(500, { message: "Internal error" })).toEqual({ ok: false, error: "JSearch HTTP 500: Internal error" });
    expect(parseJSearchResponse(200, { status: "ERROR", error: { message: "Invalid parameter" } })).toEqual({ ok: false, error: 'JSearch status "ERROR": Invalid parameter' });
    expect(parseJSearchResponse(200, { status: "OK", parameters: {} })).toEqual({ ok: false, error: "JSearch response has no data array (keys: status, parameters)" });
    expect(parseJSearchResponse(200, "<html>")).toMatchObject({ ok: false });
    expect(describeJSearchResponse(200, { status: "OK", request_id: "r", parameters: {}, data: [{ job_id: "a", job_title: "b" }] })).toMatchObject({
      httpStatus: 200,
      topLevelKeys: ["status", "request_id", "parameters", "data"],
      status: "OK",
      dataLength: 1,
      firstJobKeys: ["job_id", "job_title"],
    });
  });

  it("matches KL / Selangor / Federal Territory / Wilayah Persekutuan states case-insensitively", () => {
    const at = (o: Partial<RawJob>) => locationCheck(raw({ job_city: null, ...o }), P.areas, false).ok;
    expect(at({ job_state: "Federal Territory of Kuala Lumpur" })).toBe(true);
    expect(at({ job_state: "Wilayah Persekutuan" })).toBe(true);
    expect(at({ job_state: "Wilayah Persekutuan Kuala Lumpur" })).toBe(true);
    expect(at({ job_state: "SELANGOR" })).toBe(true);
    expect(at({ job_state: "kuala lumpur" })).toBe(true);
    expect(at({ job_city: "PETALING JAYA", job_state: "" })).toBe(true);
    expect(at({ job_state: "Penang" })).toBe(false);
    expect(at({ job_state: "Johor" })).toBe(false);
    // remote, no city, country MY
    expect(locationCheck(raw({ job_city: null, job_state: null, job_country: "MY", job_is_remote: true }), P.areas, true).ok).toBe(true);
    expect(locationCheck(raw({ job_city: "", job_state: "", job_country: "my", job_is_remote: true }), P.areas, false).ok).toBe(true);
  });
});

describe("Job Finder grouping, labels and tiers", () => {
  const posting = (over: Partial<JobPosting>): JobPosting => ({
    jobId: "x",
    title: "Growth Manager",
    employer: "Kopi Labs Sdn Bhd",
    isRemote: false,
    workSetup: "onsite",
    description: "",
    score: 50,
    query: "q",
    ...over,
  });

  it("normalises company names", () => {
    expect(cleanCompanyName("Lantern Pay (M) Sdn. Bhd.")).toBe("Lantern Pay");
    expect(cleanCompanyName("Maxis Berhad")).toBe("Maxis");
    expect(companyKey("Kopi Labs Sdn Bhd")).toBe(companyKey("KOPI LABS SDN. BHD."));
  });

  it("groups by company, keeps the top job and counts other roles", () => {
    const list = groupCompanies(
      [posting({ jobId: "a", score: 40 }), posting({ jobId: "b", employer: "Kopi Labs Sdn. Bhd.", title: "Performance Marketing Manager", score: 90 }), posting({ jobId: "c", employer: "Other Co", score: 60 })],
      P.bigBrands,
    );
    expect(list.map((c) => [c.name, c.topJob.jobId, c.otherRoles])).toEqual([
      ["Kopi Labs", "b", 1],
      ["Other Co", "c", 0],
    ]);
  });

  it("labels recruiters and big brands (word match: Digi, not Digital)", () => {
    expect(companyLabel("TalentHub Recruitment Sdn Bhd", [], P.bigBrands)).toBe("Recruiter");
    expect(companyLabel("Acme", [posting({ recruiterHint: true })], P.bigBrands)).toBe("Recruiter");
    expect(companyLabel("Shopee Malaysia", [], P.bigBrands)).toBe("Big brand");
    expect(companyLabel("TM Global", [], P.bigBrands)).toBe("Big brand");
    expect(companyLabel("Digital Bloom Studio", [], P.bigBrands)).toBe("SME");
    expect(companyLabel("ATM Solutions", [], P.bigBrands)).toBe("SME");
  });

  it("ranks inboxes for a pitch: hr@/careers@ first, billing@ never", () => {
    expect(rankJobEmails(["billing@a.my", "info@a.my", "sales@a.my", "nadia@a.my", "careers@a.my"])).toEqual(["careers@a.my", "nadia@a.my", "info@a.my", "sales@a.my"]);
    expect(jobEmailRank("accounts@a.my")).toBeNull();
  });

  it("works out tiers from enrichment", () => {
    const e = (over: object) => ({ at: 0, emails: [], notes: [], ...over });
    expect(companyTier("SME", undefined)).toBe("Not enriched");
    expect(companyTier("SME", e({ person: { name: "A B", email: "a@x.my", status: "verified", source: "hunter" } }))).toBe("Job A");
    expect(companyTier("SME", e({ person: { name: "A B", email: "a@x.my", status: "unverified_guess", source: "pattern" } }))).toBe("Job B");
    expect(companyTier("SME", e({ inbox: "careers@x.my" }))).toBe("Job B");
    expect(companyTier("SME", e({ inbox: "info@x.my" }))).toBe("Job C");
    expect(companyTier("SME", e({ phone: "03-1234" }))).toBe("Job C");
    expect(companyTier("Recruiter", e({ inbox: "hr@x.my" }))).toBe("Recruiter");
    expect(companyTier("Big brand", undefined)).toBe("Big brand");
  });

  it("builds the queries: keyword in Kuala Lumpur, then remote searches", () => {
    expect(buildQueries(["growth manager", " growth manager "], ["digital marketing in Malaysia"])).toEqual([
      { q: "growth manager in Kuala Lumpur", remote: false },
      { q: "digital marketing in Malaysia", remote: true },
    ]);
  });
});

// ─── Pipeline with JSearch + websites mocked ───────────────────────────────────

const JOBS: Record<string, RawJob[]> = {
  "performance marketing in Kuala Lumpur": [
    raw({ job_id: "k1", employer_website: "https://kopilabs-qa.my", job_apply_link: "https://apply/k1", job_min_salary: 6000, job_max_salary: 8000, job_salary_period: "MONTH" }),
    raw({ job_id: "p1", job_city: "George Town", job_state: "Penang", employer_name: "Northpoint" }),
    raw({ job_id: "l1", employer_name: "Batik & Co", job_title: "Social Media Marketing Executive", job_max_salary: 2400, job_salary_period: "MONTH" }),
    raw({ job_id: "s1", employer_name: "Shopee Malaysia", job_title: "Digital Marketing Manager" }),
  ],
  "growth manager in Kuala Lumpur": [
    raw({ job_id: "k1", employer_website: "https://kopilabs-qa.my" }), // duplicate job_id
    raw({ job_id: "k2", employer_name: "KOPI LABS SDN. BHD.", employer_website: "https://kopilabs-qa.my", job_title: "Growth Manager" }),
    raw({ job_id: "r1", employer_name: "TalentHub Recruitment Sdn Bhd", employer_website: "https://talenthub-qa.my", job_title: "Digital Marketing Manager", job_description: "Our client is hiring. CRM, Meta Ads." }),
    raw({ job_id: "c1", employer_name: "Bina Teguh", job_title: "Project Manager", job_description: "High-rise residential construction." }),
  ],
};

const SITES: Record<string, string> = {
  "https://kopilabs-qa.my/": `<html><body><h1>Kopi Labs</h1><p>Careers: <a href="mailto:careers@kopilabs-qa.my">careers@kopilabs-qa.my</a> · billing@kopilabs-qa.my · hello@kopilabs-qa.my</p>
    <div class="team"><p>Nadia Hamzah</p><p>Head of Marketing</p><p>nadia@kopilabs-qa.my</p></div></body></html>`,
  "https://talenthub-qa.my/": `<html><body>Send your CV to jobs@talenthub-qa.my</body></html>`,
};

describe("Job Finder pipeline", () => {
  const calls: string[] = [];
  beforeEach(async () => {
    calls.length = 0;
    process.env.JSEARCH_API_KEY = "test-key";
    await saveProfile(DEFAULT_PROFILE);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = new URL(String(input));
        if (url.hostname === "jsearch.p.rapidapi.com") {
          calls.push(url.searchParams.get("query")!);
          expect(url.searchParams.get("num_pages")).toBe("1");
          expect(url.searchParams.get("country")).toBe("my");
          const h = init?.headers as Record<string, string>;
          expect(Object.keys(h).sort()).toEqual(["x-rapidapi-host", "x-rapidapi-key"]);
          expect(h["x-rapidapi-host"]).toBe("jsearch.p.rapidapi.com");
          expect(url.pathname).toBe("/search-v2");
          expect(url.searchParams.has("language")).toBe(false);
          expect(url.searchParams.has("page")).toBe(false);
          const query = url.searchParams.get("query")!;
          if (query.startsWith("quota")) return new Response(JSON.stringify({ message: "You have exceeded the MONTHLY quota" }), { status: 429 });
          if (query.startsWith("broken")) return Response.json({ status: "ERROR", request_id: "r1", error: { message: "Invalid parameter" } });
          if (query.startsWith("nodata")) return Response.json({ status: "OK", request_id: "r2", parameters: {} });
          return Response.json({ status: "OK", request_id: "x", parameters: {}, data: JOBS[query] ?? [] });
        }
        const page = SITES[`${url.origin}${url.pathname}`];
        if (url.pathname === "/robots.txt") return new Response("", { status: 404 });
        if (page) return new Response(page, { status: 200, headers: { "content-type": "text/html" } });
        return new Response("not found", { status: 404, headers: { "content-type": "text/html" } });
      }),
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.JSEARCH_API_KEY;
    delete process.env.JSEARCH_MONTHLY_LIMIT;
  });

  async function runAll(id: string) {
    let r = await stepJobRun(id);
    while (r.status === "running") r = await stepJobRun(id);
    return r;
  }

  it("runs 2 keywords: counts 2 requests, filters with reasons, groups duplicates, labels companies", async () => {
    const before = (await jsearchUsage()).used;
    const run = await createJobRun({ keywords: ["performance marketing", "growth manager"], remoteQueries: [], datePosted: "month" });
    const done = await runAll(run.id);
    expect(calls).toEqual(["performance marketing in Kuala Lumpur", "growth manager in Kuala Lumpur"]);
    expect((await jsearchUsage()).used).toBe(before + 2);
    expect(done.requestsUsed).toBe(2);
    expect(done.duplicates).toBe(1);
    expect(Object.fromEntries(done.filtered.map((f) => [f.jobId, f.reason]))).toEqual({
      p1: "Outside area (George Town, Penang)",
      l1: "Pay below RM 3,000 (≈ RM 2,400/month)",
      c1: "Project/Account Manager with no digital or marketing context",
    });
    const byName = Object.fromEntries(done.companies.map((c) => [c.name, c]));
    expect(byName["Kopi Labs"].otherRoles).toBe(1);
    expect(byName["Kopi Labs"].label).toBe("SME");
    expect(byName["TalentHub Recruitment"].label).toBe("Recruiter");
    expect(byName["Shopee Malaysia"].label).toBe("Big brand");
  });

  it("records a bad response as a failed search (not 0 jobs) and re-processes saved responses without new requests", async () => {
    const run = await createJobRun({ keywords: ["performance marketing", "broken", "nodata", "growth manager"], remoteQueries: [], datePosted: "month" });
    const done = await runAll(run.id);
    expect(done.requestsUsed).toBe(4);
    expect(done.errors?.map((e) => [e.q, e.message])).toEqual([
      ["broken in Kuala Lumpur", 'JSearch status "ERROR": Invalid parameter'],
      ["nodata in Kuala Lumpur", "JSearch response has no data array (keys: status, request_id, parameters)"],
    ]);
    expect(done.rawSaved).toEqual([0, 1, 2, 3]);
    expect(done.log.some((l) => l.level === "error" && /broken/.test(l.msg))).toBe(true);
    const before = { raw: done.rawCount, kept: done.postings.length, filtered: done.filtered.length, companies: done.companies.length };

    const n = calls.length;
    const again = await reprocessJobRun(run.id);
    expect(calls.length).toBe(n); // no new API calls
    expect({ raw: again.rawCount, kept: again.postings.length, filtered: again.filtered.length, companies: again.companies.length }).toEqual(before);
    expect(again.errors).toHaveLength(2);
    expect(again.requestsUsed).toBe(4);
  });

  it("blocks a run that would pass the monthly limit, and stops on 429 keeping results", async () => {
    const used = (await jsearchUsage()).used;
    process.env.JSEARCH_MONTHLY_LIMIT = String(used + 1);
    await expect(createJobRun({ keywords: ["a", "b"], remoteQueries: [], datePosted: "week" })).rejects.toThrow(/needs 2 JSearch requests but only 1/);
    process.env.JSEARCH_MONTHLY_LIMIT = "1000";
    const run = await createJobRun({ keywords: ["performance marketing", "quota"], remoteQueries: [], datePosted: "week" });
    const done = await runAll(run.id);
    expect(done.status).toBe("stopped");
    expect(done.stopReason).toMatch(/quota exceeded \(429\)/);
    expect(done.errors?.[0].q).toBe("quota in Kuala Lumpur");
    expect(done.cursor).toBe(1);
    expect(done.companies.length).toBeGreaterThan(0);
  });

  it("enriches a company from its website (hr@ first, named marketing lead) and exports exact Leads headers", async () => {
    const run = await createJobRun({ keywords: ["performance marketing", "growth manager"], remoteQueries: [], datePosted: "month" });
    await runAll(run.id);
    const kopi = (await getJobRun(run.id))!.companies.find((c) => c.name === "Kopi Labs")!;
    const c = await enrichJobCompany(run.id, kopi.id);
    expect(c.enrich?.emails[0]).toBe("nadia@kopilabs-qa.my");
    expect(c.enrich?.inbox).toBe("careers@kopilabs-qa.my");
    expect(c.enrich?.emails).not.toContain("billing@kopilabs-qa.my");
    expect(c.enrich?.person).toMatchObject({ name: "Nadia Hamzah", title: "Head of Marketing", email: "nadia@kopilabs-qa.my", status: "verified", source: "website" });
    expect(c.tier).toBe("Job A");

    const shopee = (await getJobRun(run.id))!.companies.find((x) => x.label === "Big brand")!;
    await expect(enrichJobCompany(run.id, shopee.id)).rejects.toThrow(/big brand — skipped by default/);

    const recruiter = (await getJobRun(run.id))!.companies.find((x) => x.label === "Recruiter")!;
    expect((await enrichJobCompany(run.id, recruiter.id)).tier).toBe("Recruiter");

    const final = (await getJobRun(run.id))!;
    const leads = buildLeads(final);
    expect(leads[0]).toMatchObject({
      first_name: "Nadia",
      email: "nadia@kopilabs-qa.my",
      agency: "Kopi Labs",
      status: "Active",
      last_step: 0,
      thread_id: "",
      work_setup: "On-site",
      tier: "Job A",
      personal_line: personalLine("Kopi Labs", final.companies.find((x) => x.name === "Kopi Labs")!.topJob.title),
    });
    const hold = leads.find((l) => l.tier === "Recruiter")!;
    expect(hold).toMatchObject({ first_name: "TalentHub Recruitment team", email: "jobs@talenthub-qa.my", status: "Hold" });
    expect(buildEmailsCsv(final)).toBe("email\r\nnadia@kopilabs-qa.my\r\njobs@talenthub-qa.my\r\n");

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await buildJobsXlsx(final, await getProfile())) as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Summary", "Jobs", "Filtered out", "Leads"]);
    const header = (wb.getWorksheet("Leads")!.getRow(1).values as string[]).slice(1);
    expect(header).toEqual([...LEAD_COLUMNS]);
    expect(LEAD_COLUMNS.join(",")).toBe("first_name,email,agency,personal_line,status,last_step,thread_id,last_sent,start_date,job_title,job_link,posted_date,job_type,work_setup,tier");
  });
});
