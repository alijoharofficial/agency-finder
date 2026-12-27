// Job Finder: shared types and defaults (safe to import from client components).
import type { DmEmailStatus } from "@/lib/types";

export const DATE_POSTED = ["today", "3days", "week", "month"] as const;
export type DatePosted = (typeof DATE_POSTED)[number];
export const DATE_POSTED_LABEL: Record<DatePosted, string> = { today: "Today", "3days": "Last 3 days", week: "Last week", month: "Last month" };

export const WORK_SETUPS = ["remote", "hybrid", "onsite"] as const;
export type WorkSetup = (typeof WORK_SETUPS)[number];
export const WORK_SETUP_LABEL: Record<WorkSetup, string> = { remote: "Remote", hybrid: "Hybrid", onsite: "On-site" };

export const JOB_TYPES = ["full-time", "part-time", "contract", "freelance", "permanent", "internship"] as const;
export type JobType = (typeof JOB_TYPES)[number];

export const JSEARCH_MONTHLY_FREE = 200;

export interface JobProfile {
  name: string;
  targetTitles: string[];
  minMonthlyPay: number;
  areas: string[];
  workSetups: WorkSetup[];
  jobTypes: JobType[];
  availability: string;
  /** Searched as "<keyword> in Kuala Lumpur". */
  keywords: string[];
  /** Searched as-is with work_from_home=true. */
  remoteQueries: string[];
  bigBrands: string[];
  nextSteps: string[];
}

export const DEFAULT_PROFILE: JobProfile = {
  name: "Ali",
  targetTitles: [
    "Performance Marketing",
    "Digital Marketing Manager",
    "Social Media Marketing",
    "Growth Manager",
    "AI Automation",
    "Process Automation",
    "Project Manager",
    "Account Manager",
  ],
  minMonthlyPay: 3000,
  areas: [
    "Kuala Lumpur",
    "Petaling Jaya",
    "Subang Jaya",
    "Shah Alam",
    "Cyberjaya",
    "Putrajaya",
    "Puchong",
    "Cheras",
    "Kajang",
    "Klang",
    "Ampang",
    "Bangsar",
    "Mont Kiara",
    "Damansara",
    "Sri Petaling",
    "Bukit Jalil",
    "Seri Kembangan",
  ],
  workSetups: ["remote", "hybrid", "onsite"],
  jobTypes: ["full-time", "part-time", "contract", "freelance", "permanent"],
  availability: "Immediately",
  keywords: [
    "performance marketing",
    "digital marketing manager",
    "digital marketing executive",
    "social media marketing",
    "paid media specialist",
    "Meta Ads specialist",
    "Google Ads specialist",
    "growth manager",
    "marketing automation",
    "AI automation",
    "process automation",
    "digital project manager",
    "digital account manager",
    "CRM executive",
  ],
  remoteQueries: ["digital marketing in Malaysia", "marketing automation in Malaysia"],
  bigBrands: ["Shopee", "Lazada", "ZALORA", "Grab", "Astro", "Maybank", "CIMB", "Petronas", "AirAsia", "Celcom", "Maxis", "Digi", "TM"],
  nextSteps: ["Run Job Finder weekly", "Enrich SMEs", "Export Leads", "Import into Google Sheet", "Check 11am report"],
};

export interface JobQuery {
  /** Full query string sent to JSearch. */
  q: string;
  remote: boolean;
}

export interface JobPosting {
  jobId: string;
  title: string;
  employer: string;
  employerWebsite?: string;
  city?: string;
  state?: string;
  location?: string;
  isRemote: boolean;
  workSetup: WorkSetup;
  postedAt?: string; // ISO
  employmentType?: string; // "Full-time", "Contract"…
  salaryMonthly?: number; // RM / month (rounded)
  salaryText?: string;
  applyLink?: string;
  publisher?: string;
  description: string; // first 300 chars
  score: number;
  query: string;
  /** Recruiter signal from the full description ("our client…"). */
  recruiterHint?: boolean;
  companyType?: string;
}

export interface FilteredJob {
  jobId: string;
  title: string;
  employer: string;
  location?: string;
  reason: string;
}

export type CompanyLabel = "Recruiter" | "Big brand" | "SME";
export type JobTier = "Job A" | "Job B" | "Job C" | "Recruiter" | "Big brand" | "Not enriched";
export const TIER_ORDER: JobTier[] = ["Job A", "Job B", "Job C", "Recruiter", "Big brand", "Not enriched"];

export interface CompanyPerson {
  name: string;
  title?: string;
  email?: string;
  status?: DmEmailStatus;
  linkedin?: string;
  source: "website" | "hunter" | "snov" | "pattern";
}

export interface CompanyEnrichment {
  at: number;
  website?: string;
  phone?: string;
  address?: string;
  mapsUrl?: string;
  /** All usable emails, best first (hr@/careers@ → named people → hello@/info@ → sales@/admin@). */
  emails: string[];
  /** Best role inbox, if any. */
  inbox?: string;
  person?: CompanyPerson;
  notes: string[];
}

export interface JobCompany {
  /** Normalised company key. */
  id: string;
  name: string;
  label: CompanyLabel;
  topJob: JobPosting;
  /** Other kept roles at this company (besides the top one). */
  otherRoles: number;
  jobIds: string[];
  score: number;
  enrich?: CompanyEnrichment;
  tier: JobTier;
}

export interface JobRunLog {
  at: number;
  msg: string;
  level: "info" | "warn" | "error";
}

export type JobRunStatus = "running" | "done" | "stopped" | "error";

export interface JobRun {
  id: string;
  createdAt: number;
  updatedAt: number;
  status: JobRunStatus;
  demo: boolean;
  params: { keywords: string[]; remoteQueries: string[]; datePosted: DatePosted; employmentTypes?: string[] };
  queries: JobQuery[];
  /** Searches that failed (bad status, status ≠ "OK", no data array…) — shown in red, never counted as 0 jobs. */
  errors?: JobQueryError[];
  /** Raw responses saved in Redis for 24 h (index = query position). */
  rawSaved?: number[];
  /** Made by the "Test 1 request" button. */
  debug?: boolean;
  reprocessedAt?: number;
  cursor: number;
  requestsUsed: number;
  stopReason?: string;
  log: JobRunLog[];
  rawCount: number;
  duplicates: number;
  postings: JobPosting[];
  filtered: FilteredJob[];
  companies: JobCompany[];
}

export interface JobQueryError {
  at: number;
  q: string;
  message: string;
}

export interface JobRunSummary {
  id: string;
  createdAt: number;
  updatedAt: number;
  status: JobRunStatus;
  demo: boolean;
  queries: number;
  cursor: number;
  requestsUsed: number;
  rawCount: number;
  kept: number;
  filtered: number;
  companies: number;
  tiers: Partial<Record<JobTier, number>>;
  datePosted: DatePosted;
}

export function tierCounts(companies: JobCompany[]): Partial<Record<JobTier, number>> {
  const out: Partial<Record<JobTier, number>> = {};
  for (const c of companies) out[c.tier] = (out[c.tier] ?? 0) + 1;
  return out;
}

export function jobRunSummary(r: JobRun): JobRunSummary {
  return {
    id: r.id,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    status: r.status,
    demo: r.demo,
    queries: r.queries.length,
    cursor: r.cursor,
    requestsUsed: r.requestsUsed,
    rawCount: r.rawCount,
    kept: r.postings.length,
    filtered: r.filtered.length,
    companies: r.companies.length,
    tiers: tierCounts(r.companies),
    datePosted: r.params.datePosted,
  };
}

/** Queries for a run: "<keyword> in Kuala Lumpur" per keyword, then the remote searches. */
export function buildQueries(keywords: string[], remoteQueries: string[]): JobQuery[] {
  const clean = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))];
  return [...clean(keywords).map((k) => ({ q: `${k} in Kuala Lumpur`, remote: false })), ...clean(remoteQueries).map((q) => ({ q, remote: true }))];
}
