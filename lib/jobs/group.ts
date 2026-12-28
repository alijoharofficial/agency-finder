// Job Finder: group kept postings by company, label them and work out each company's tier.
import { isGenericEmail } from "@/lib/crawler/extract";
import { bigBrandSignal, isJobBoard, validateEnrichment } from "./quality";
import type { CompanyEnrichment, CompanyLabel, JobCompany, JobPosting, JobTier, MatchConfidence } from "./types";

const PAREN_RE = /\(\s*(?:m|malaysia)\s*\)/gi;
const SUFFIX_RE = /\b(?:sdn\.?\s*bhd\.?|bhd\.?|berhad|plc|pte\.?\s*ltd\.?|ltd\.?|limited|inc\.?|llc)(?=\s|$|[,.)])/gi;

/** Clean display name: "Acme Digital (M) Sdn. Bhd." → "Acme Digital". */
export function cleanCompanyName(name: string): string {
  return (
    name
      .replace(PAREN_RE, " ")
      .replace(SUFFIX_RE, " ")
      .replace(/\(\s*\)/g, " ")
      .replace(/\s+[,.-]+\s*$/, "")
      .replace(/\s{2,}/g, " ")
      .trim()
      .replace(/[,.\s-]+$/, "") || name.trim()
  );
}

/** Grouping key: clean name, lowercased, punctuation and spaces removed. */
export function companyKey(name: string): string {
  return cleanCompanyName(name)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "");
}

const RECRUITER_RE =
  /\b(?:recruit(?:ment|ers?|ing)?|staffing|headhunt(?:ers?|ing)?|manpower|executive search|talent (?:solutions|partners|search)|hr (?:consult(?:ing|ancy|ants?)|solutions|outsourcing|services)|human resources? (?:consult(?:ing|ancy)|solutions)|employment agency|workforce solutions|placement|kelly services|adecco|randstad|manpowergroup|michael page|robert walters|hays|agensi pekerjaan)\b/i;

export interface LabelResult {
  label: CompanyLabel;
  reason: string;
}

function inList(name: string, list: string[]): string | undefined {
  const n = cleanCompanyName(name).toLowerCase();
  const full = name.toLowerCase();
  return list.find((b) => {
    const bb = b.trim().toLowerCase();
    if (!bb) return false;
    const re = new RegExp(`(?:^|[^\\p{L}\\p{N}])${bb.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|[^\\p{L}\\p{N}])`, "u");
    return re.test(n) || re.test(full);
  });
}

/** Label with the reason: Job board → Recruiter → Big brand (list, public-listed, multinational / 500+ staff) → SME. */
export function labelCompany(name: string, jobs: JobPosting[], bigBrands: string[]): LabelResult {
  if (isJobBoard(name)) return { label: "Job board", reason: "job board, not the employer" };
  if (RECRUITER_RE.test(name)) return { label: "Recruiter", reason: "recruitment agency name" };
  if (jobs.some((j) => j.companyType && /staffing|recruit/i.test(j.companyType))) return { label: "Recruiter", reason: "company type: staffing" };
  const listed = inList(name, bigBrands);
  if (listed) return { label: "Big brand", reason: `in big-brand list (${listed})` };
  const hint = jobs.find((j) => j.bigHint)?.bigHint ?? bigBrandSignal(name, "");
  if (hint) return { label: "Big brand", reason: hint };
  // Postings that say "our client…" are usually agencies hiring for someone else.
  if (jobs.length && jobs.every((j) => j.recruiterHint)) return { label: "Recruiter", reason: '"our client" in every post' };
  return { label: "SME", reason: "" };
}

export function companyLabel(name: string, jobs: JobPosting[], bigBrands: string[]): CompanyLabel {
  return labelCompany(name, jobs, bigBrands).label;
}

/** Role inboxes ranked for a job pitch: hr@/careers@ first, billing@ never. Lower = better; null = never use. */
export function jobEmailRank(email: string): number | null {
  const local = email.split("@")[0].toLowerCase();
  if (/^(?:billing|accounts?|finance|invoice|invoices|payable|payment|payments|ar|ap|noreply|no-reply|donotreply)$/.test(local)) return null;
  if (/^(?:hr|careers?|jobs?|talent|recruit(?:ment|ing)?|hiring|people|humanresources?|resume|cv)\b/.test(local)) return 0;
  if (!isGenericEmail(email)) return 1; // a named person
  if (/^(?:hello|hi|info|contact|enquir(?:y|ies)|inquir(?:y|ies)|general|team|office)\b/.test(local)) return 2;
  if (/^(?:sales|admin|marketing|support|cs|customerservice|service|business|biz)\b/.test(local)) return 3;
  return 4;
}

export function rankJobEmails(emails: string[]): string[] {
  return [...new Set(emails.map((e) => e.toLowerCase()))]
    .map((e) => ({ e, r: jobEmailRank(e) }))
    .filter((x): x is { e: string; r: number } => x.r !== null)
    .sort((a, b) => a.r - b.r)
    .map((x) => x.e);
}

/** Decision-maker title priority for a job pitch: marketing leads, then HR / talent, then founders. Lower = better. */
export function jobTitleRank(title: string | undefined): number {
  const t = (title ?? "").toLowerCase();
  if (
    /\b(?:head of (?:digital )?marketing|marketing (?:director|manager|lead|head)|digital marketing (?:manager|lead|head)|cmo|chief marketing officer|growth (?:manager|lead|director)|head of growth)\b/.test(
      t,
    )
  )
    return 0;
  if (/\b(?:hr|human resources?|talent acquisition|recruit(?:er|ment)|people (?:&|and) culture|head of people)\b/.test(t)) return 1;
  if (/\b(?:co[- ]?founder|founder|owner|ceo|chief executive|managing director|\bmd\b)\b/.test(t)) return 2;
  if (/\b(?:director|general manager|head of)\b/.test(t)) return 3;
  return 9;
}

/** Tier from what enrichment found. Low match confidence → Job C. Big brands and job boards keep their own tier. */
export function companyTier(label: CompanyLabel, e: CompanyEnrichment | undefined, confidence?: MatchConfidence): JobTier {
  if (label === "Job board") return "Job board";
  if (label === "Big brand") return "Big brand";
  if (e && confidence === "Low") return "Job C";
  if (label === "Recruiter") return "Recruiter";
  if (!e) return "Not enriched";
  if (e.person?.email && e.person.status === "verified") return "Job A";
  if ((e.person?.email && e.person.name) || (e.inbox && jobEmailRank(e.inbox) === 0)) return "Job B";
  return "Job C";
}

/** Re-check a company's stored enrichment with the matching rules and set confidence, "needs check" and tier. */
export function applyEnrichment(c: JobCompany, enrich: CompanyEnrichment | undefined, employerWebsite: string | undefined): JobCompany {
  if (!enrich)
    return {
      ...c,
      enrich: undefined,
      confidence: undefined,
      needsCheck: undefined,
      tier: companyTier(c.label, undefined),
    };
  const v = validateEnrichment(c.name, enrich, employerWebsite);
  return {
    ...c,
    enrich: v.enrich,
    confidence: v.confidence,
    needsCheck: v.needsCheck || undefined,
    tier: companyTier(c.label, v.enrich, v.confidence),
  };
}

/** Group postings by company; keep the highest-scoring job per company, count the other roles. Keeps (and re-checks) prior enrichment. */
export function groupCompanies(postings: JobPosting[], bigBrands: string[], previous: JobCompany[] = []): JobCompany[] {
  const prev = new Map(previous.map((c) => [c.id, c]));
  const byKey = new Map<string, JobPosting[]>();
  for (const p of postings) {
    const k = companyKey(p.employer) || p.employer.toLowerCase();
    const list = byKey.get(k) ?? [];
    list.push(p);
    byKey.set(k, list);
  }
  const out: JobCompany[] = [];
  for (const [id, jobs] of byKey) {
    jobs.sort((a, b) => b.score - a.score || (Date.parse(b.postedAt ?? "") || 0) - (Date.parse(a.postedAt ?? "") || 0));
    const top = jobs[0];
    const { label, reason } = labelCompany(top.employer, jobs, bigBrands);
    const before = prev.get(id);
    const base: JobCompany = {
      id,
      name: cleanCompanyName(top.employer),
      label,
      labelReason: reason || undefined,
      topJob: top,
      otherRoles: jobs.length - 1,
      jobIds: jobs.map((j) => j.jobId),
      score: top.score,
      tier: "Not enriched",
      flags: before?.flags,
    };
    const employerWebsite = jobs.find((j) => j.employerWebsite)?.employerWebsite;
    out.push(applyEnrichment(base, label === "Job board" ? undefined : before?.enrich, employerWebsite));
  }
  return out.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}
