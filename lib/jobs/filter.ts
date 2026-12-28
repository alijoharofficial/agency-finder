// Job Finder: turn raw JSearch jobs into kept postings (with a score) or filtered-out rows (with a reason).
// Pure functions — unit tested in tests/job-finder.test.ts.
import { bigBrandSignal, languageCheck, parseSalaryString, roleCheck } from "./quality";
import type { FilteredJob, JobPosting, JobProfile, JobType, WorkSetup } from "./types";

/** The subset of a JSearch job we read (all fields optional — parsed defensively). */
export interface RawJob {
  job_id?: string;
  job_title?: string;
  employer_name?: string;
  employer_website?: string | null;
  employer_company_type?: string | null;
  job_publisher?: string;
  job_employment_type?: string | null;
  job_employment_types?: string[] | null;
  job_apply_link?: string;
  job_description?: string;
  job_is_remote?: boolean | null;
  job_posted_at_datetime_utc?: string | null;
  job_posted_at_timestamp?: number | null;
  job_city?: string | null;
  job_state?: string | null;
  job_country?: string | null;
  job_location?: string | null;
  job_min_salary?: number | null;
  job_max_salary?: number | null;
  job_salary_period?: string | null;
  job_salary_currency?: string | null;
  /** Free-text salary, e.g. "RM 4,000-5,000 a month". */
  job_salary_string?: string | null;
}

const lc = (s: string | null | undefined) => (s ?? "").toLowerCase();
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Salary → RM per month (hour × 176, day × 22, week × 4.33, year / 12). */
export function monthlySalary(amount: number, period: string | null | undefined): number {
  const p = lc(period);
  if (p.startsWith("hour")) return amount * 176;
  if (p.startsWith("day")) return amount * 22;
  if (p.startsWith("week")) return amount * 4.33;
  if (p.startsWith("year") || p.startsWith("annual")) return amount / 12;
  if (!p && amount > 30000) return amount / 12; // unlabelled annual figure
  return amount;
}

export function employmentType(raw: RawJob): {
  label?: string;
  type?: JobType;
} {
  const t = lc(raw.job_employment_type || raw.job_employment_types?.[0]).replace(/[\s_-]/g, "");
  if (!t) return {};
  if (t.includes("fulltime")) return { label: "Full-time", type: "full-time" };
  if (t.includes("parttime")) return { label: "Part-time", type: "part-time" };
  if (t.includes("contract")) return { label: "Contract", type: "contract" };
  if (t.includes("intern")) return { label: "Internship", type: "internship" };
  if (t.includes("freelanc")) return { label: "Freelance", type: "freelance" };
  if (t.includes("permanent")) return { label: "Permanent", type: "permanent" };
  return { label: raw.job_employment_type ?? undefined };
}

export function workSetup(raw: RawJob): WorkSetup {
  if (raw.job_is_remote) return "remote";
  const text = `${lc(raw.job_title)} ${lc(raw.job_description).slice(0, 3000)}`;
  if (/\bhybrid\b/.test(text)) return "hybrid";
  if (/\b(?:fully remote|100% remote|remote[- ]first|work from home|wfh)\b/.test(text)) return "remote";
  return "onsite";
}

function isMalaysia(raw: RawJob): boolean {
  const c = lc(raw.job_country).trim();
  return !c || c === "my" || c === "mys" || c === "malaysia" || /malaysia/.test(lc(raw.job_location));
}

/** States that count as "around KL" on their own (job_city is often empty). */
const AREA_STATE_RE =
  /^(?:kuala lumpur|selangor|putrajaya|federal territory of (?:kuala lumpur|putrajaya)|wilayah persekutuan(?: kuala lumpur| putrajaya)?|w\.?\s?p\.?(?: kuala lumpur| putrajaya)?)$/;
const norm = (s: string | null | undefined) => lc(s).replace(/\s+/g, " ").trim();

/**
 * Location rule (case-insensitive): city / state / location text matches the area list, the state is
 * Kuala Lumpur / Selangor / Federal Territory / Wilayah Persekutuan / Putrajaya, or the job is remote
 * in Malaysia (job_city may be empty).
 */
export function locationCheck(raw: RawJob, areas: string[], remoteQuery: boolean): { ok: boolean; where: string } {
  const where = [raw.job_city, raw.job_state].filter((x) => x && x.trim()).join(", ") || raw.job_location || "";
  const text = lc(`${raw.job_city ?? ""} | ${raw.job_state ?? ""} | ${raw.job_location ?? ""}`);
  const setup = workSetup(raw);
  if ((raw.job_is_remote || (remoteQuery && setup === "remote")) && isMalaysia(raw)) return { ok: true, where: where || "Remote (Malaysia)" };
  if (!isMalaysia(raw)) return { ok: false, where: where || raw.job_country || "" };
  if (AREA_STATE_RE.test(norm(raw.job_state))) return { ok: true, where };
  const hit = areas.some((a) => {
    const area = a.trim().toLowerCase();
    if (!area) return false;
    return new RegExp(`\\b${escape(area)}\\b`).test(text) || (area === "kuala lumpur" && /\bkl\b|w\.?\s?p\.? kuala lumpur|wilayah persekutuan/.test(text));
  });
  return { ok: hit, where };
}

const CONTEXT_RE = /\b(?:digital|marketing|campaigns?|agency|media|advertising|crm|automation|software|e-?commerce|growth)\b/i;
const IT_RE = /\bIT\b/; // case-sensitive on purpose: "IT", not "it"
const EXCLUDE_TITLE_RE =
  /\b(?:construction|civil|structural|mechanical|electrical|m&e|mep|engineering|engineer|property|real estate|facilit(?:y|ies)|building|quantity surveyor|site (?:manager|supervisor)|banking|bancassurance|relationship manager|wealth|insurance agent|loan|mortgage)\b/i;

/** Relevance: PM / AM roles need a digital context; construction, engineering, property, facilities and banking-sales roles are removed. */
export function relevanceCheck(title: string, description: string): string | null {
  if (EXCLUDE_TITLE_RE.test(title) && !/\b(?:marketing|growth|automation|crm|software)\b/i.test(title)) {
    const m = title.match(EXCLUDE_TITLE_RE);
    return `Not a marketing role ("${m?.[0]}" in title)`;
  }
  if (/\b(?:project|account) manager\b/i.test(title)) {
    const hay = `${title}\n${description}`;
    if (!CONTEXT_RE.test(hay) && !IT_RE.test(hay)) return "Project/Account Manager with no digital or marketing context";
  }
  return null;
}

export const SKILL_WORDS = [
  "Meta Ads",
  "Google Ads",
  "Facebook Ads",
  "GoHighLevel",
  "CRM",
  "HubSpot",
  "automation",
  "Zapier",
  "Make",
  "WhatsApp",
  "funnels",
  "lead generation",
  "analytics",
];

function skillHits(description: string): string[] {
  return SKILL_WORDS.filter((w) => {
    if (w === "Make") return /\bMake(?:\.com)?\b(?=[^a-z]*(?:automation|scenario|integromat|zapier|n8n))|\bMake\.com\b|\bIntegromat\b/.test(description);
    if (w === "funnels") return /\bfunnels?\b/i.test(description);
    if (w === "Meta Ads") return /\bmeta ads?\b|\bmeta (?:business|ads manager)\b/i.test(description);
    if (w === "GoHighLevel") return /\bgo ?high ?level\b|\bghl\b/i.test(description);
    if (w === "CRM") return /\bCRM\b/.test(description);
    return new RegExp(`\\b${escape(w)}\\b`, "i").test(description);
  });
}

/** Title match against the target titles: full phrase 40, most of its words 25, one key word 10. */
function titleScore(title: string, targets: string[]): number {
  const t = lc(title);
  let best = 0;
  for (const target of targets) {
    const g = lc(target);
    if (t.includes(g)) return 40;
    const words = g.split(/\s+/).filter((w) => w.length > 2);
    const hits = words.filter((w) => new RegExp(`\\b${escape(w)}`).test(t)).length;
    if (words.length && hits >= Math.max(1, Math.ceil(words.length * 0.6)) && hits >= 2) best = Math.max(best, 25);
    else if (hits) best = Math.max(best, /\b(?:marketing|growth|automation|social|performance)\b/.test(t) ? 15 : 10);
  }
  return best;
}

function daysAgo(iso: string | undefined, now: number): number | undefined {
  if (!iso) return undefined;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? Math.max(0, (now - t) / 86400_000) : undefined;
}

/**
 * Score 0–100:
 * title match up to 40 · skill words up to 30 (6 each) · posted ≤3 days 15 / ≤7 days 10 / ≤14 days 5 · salary given 15.
 */
export function scoreJob(
  p: {
    title: string;
    descriptionFull: string;
    postedAt?: string;
    salaryMonthly?: number;
  },
  targets: string[],
  now = Date.now(),
): number {
  const t = titleScore(p.title, targets);
  const skills = Math.min(30, skillHits(p.descriptionFull).length * 6);
  const d = daysAgo(p.postedAt, now);
  const recent = d === undefined ? 0 : d <= 3 ? 15 : d <= 7 ? 10 : d <= 14 ? 5 : 0;
  const salary = p.salaryMonthly ? 15 : 0;
  return Math.min(100, t + skills + recent + salary);
}

const RECRUITER_TEXT_RE = /\b(?:our client|on behalf of (?:our|a) client|my client|client of ours|we are (?:a )?(?:recruitment|staffing))\b/i;

export type Outcome = { kept: JobPosting } | { filtered: FilteredJob };

/** Apply location → pay → job type / work setup → relevance, in that order. First failing rule is the reason. */
export function evaluateJob(raw: RawJob, profile: JobProfile, query: { q: string; remote: boolean }, now = Date.now()): Outcome {
  const jobId = raw.job_id ?? `${raw.employer_name}-${raw.job_title}`;
  const title = (raw.job_title ?? "").trim() || "Untitled role";
  const employer = (raw.employer_name ?? "").trim() || "Unknown company";
  const full = raw.job_description ?? "";
  const loc = locationCheck(raw, profile.areas, query.remote);
  const base = { jobId, title, employer, location: loc.where || undefined };
  if (!loc.ok)
    return {
      filtered: {
        ...base,
        reason: `Outside area (${loc.where || "no location"})`,
      },
    };

  const role = roleCheck(title);
  if (role) return { filtered: { ...base, reason: role } };
  const lang = languageCheck(title, full);
  if (lang) return { filtered: { ...base, reason: lang } };

  // Pay: numeric fields first, else the salary text. Compared on the max (else min), in RM only.
  const currency = lc(raw.job_salary_currency);
  let inRm = !currency || currency === "myr" || currency === "rm";
  let minM = raw.job_min_salary && raw.job_min_salary > 0 ? Math.round(monthlySalary(raw.job_min_salary, raw.job_salary_period)) : undefined;
  let maxM = raw.job_max_salary && raw.job_max_salary > 0 ? Math.round(monthlySalary(raw.job_max_salary, raw.job_salary_period)) : undefined;
  const parsed = minM === undefined && maxM === undefined ? parseSalaryString(raw.job_salary_string) : null;
  if (parsed) {
    minM = parsed.min;
    maxM = parsed.max;
    inRm = parsed.currency === "MYR";
  }
  const monthly = maxM ?? minM;
  if (monthly !== undefined && inRm && monthly < profile.minMonthlyPay) {
    return {
      filtered: {
        ...base,
        reason: `Pay below RM ${profile.minMonthlyPay.toLocaleString("en-MY")} (≈ RM ${monthly.toLocaleString("en-MY")}/month)`,
      },
    };
  }

  const et = employmentType(raw);
  if (et.type && !profile.jobTypes.includes(et.type))
    return {
      filtered: { ...base, reason: `${et.label} not in your job types` },
    };
  const setup = workSetup(raw);
  if (!profile.workSetups.includes(setup))
    return {
      filtered: { ...base, reason: `${setup} roles not in your work setups` },
    };

  const irrelevant = relevanceCheck(title, full);
  if (irrelevant) return { filtered: { ...base, reason: irrelevant } };

  const postedAt = raw.job_posted_at_datetime_utc ?? (raw.job_posted_at_timestamp ? new Date(raw.job_posted_at_timestamp * 1000).toISOString() : undefined);
  const salaryText =
    raw.job_salary_string?.trim() ||
    (raw.job_min_salary || raw.job_max_salary
      ? `${[raw.job_min_salary, raw.job_max_salary].filter(Boolean).join("–")} ${raw.job_salary_currency ?? "MYR"}${raw.job_salary_period ? ` / ${lc(raw.job_salary_period)}` : ""}`
      : undefined);
  const posting: JobPosting = {
    jobId,
    title,
    employer,
    employerWebsite: raw.employer_website || undefined,
    city: raw.job_city || undefined,
    state: raw.job_state || undefined,
    location: raw.job_location || undefined,
    isRemote: Boolean(raw.job_is_remote) || setup === "remote",
    workSetup: setup,
    postedAt,
    employmentType: et.label,
    salaryMonthly: inRm ? monthly : undefined,
    salaryMin: inRm ? minM : undefined,
    salaryMax: inRm ? maxM : undefined,
    salaryText,
    applyLink: raw.job_apply_link || undefined,
    publisher: raw.job_publisher || undefined,
    description: full.replace(/\s+/g, " ").trim().slice(0, 300),
    score: 0,
    query: query.q,
    recruiterHint: RECRUITER_TEXT_RE.test(full) || undefined,
    companyType: raw.employer_company_type || undefined,
    bigHint: bigBrandSignal(employer, full) ?? undefined,
  };
  posting.score = scoreJob(
    {
      title,
      descriptionFull: full,
      postedAt,
      salaryMonthly: posting.salaryMonthly,
    },
    profile.targetTitles,
    now,
  );
  return { kept: posting };
}
