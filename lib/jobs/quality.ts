// Job Finder data-quality rules. Pure functions (no I/O) — unit tested in tests/job-quality.test.ts.
//  - role and language filters
//  - salary text parsing ("RM 4,000-5,000 a month", "MYR 60K a year")
//  - job boards and big-brand signals
//  - enrichment matching: website ↔ company name, emails ↔ website domain, real decision makers
//  - match confidence (High / Medium / Low)
import { baseDomain, FREE_MAIL_DOMAINS, hostOf } from "@/lib/crawler/extract";
import { cleanCompanyName, jobEmailRank, rankJobEmails } from "./group";
import type { CompanyEnrichment, CompanyLabel, CompanyPerson, MatchConfidence } from "./types";

// ─── 1. Role filter ────────────────────────────────────────────────────────────

const ROLE_EXCLUDE_RE =
  /\b(?:intern(?:ship)?s?|engineer(?:ing|s)?|developers?|programmers?|software|trainers?|procurement|sourcing|finance|investments?|key account|food ?service|cloud)\b/i;
const QA_RE = /\bQA\b/; // case-sensitive: "QA", not "qa" inside words

/** Titles that are not a fit, whatever the description says. */
export function roleCheck(title: string): string | null {
  const m = title.match(ROLE_EXCLUDE_RE) ?? title.match(QA_RE);
  return m ? `Role not a fit ("${m[0]}" in title)` : null;
}

const LANGS: [RegExp, string][] = [
  [/\bmandarin\b/i, "Mandarin"],
  [/\bcantonese\b/i, "Cantonese"],
  [/\bchinese\b/i, "Chinese"],
  [/\bthai\b/i, "Thai"],
  [/\bjapanese\b/i, "Japanese"],
  [/\bkorean\b/i, "Korean"],
  [/\bvietnamese\b/i, "Vietnamese"],
  [/\bbahasa indonesia\b|\bindonesian\b/i, "Bahasa Indonesia"],
];
const NEED_BEFORE = String.raw`(?:fluen(?:t|cy)|native|mother tongue|proficien(?:t|cy)|speak(?:s|ing)?|command of|conversant|business[- ]level|able to (?:read|write|speak|communicate|converse)(?: in)?|knowledge of|written and spoken|spoken and written)`;
const NEED_AFTER = String.raw`(?:speak(?:er|ers|ing)?|native|fluen(?:t|cy)|proficien(?:t|cy)|(?:is |are )?(?:required|a must|mandatory|essential|needed)|language (?:is )?(?:required|a must|mandatory|essential))`;
const OPTIONAL_RE =
  /\b(?:advantage|advantageous|a plus|is a plus|bonus|preferred|preferable|good to have|nice to have|an asset|not required|not necessary|optional)\b/i;

/** "Requires Mandarin" when the title or the description asks for another language (not when it's only "an advantage"). */
export function languageCheck(title: string, description: string): string | null {
  for (const [re, name] of LANGS) if (re.test(title) && !/new year/i.test(title)) return `Requires ${name} (in title)`;
  const text = description.replace(
    /chinese new year|lunar new year|korean (?:beauty|skincare|bbq|food|drama)|japanese (?:food|cuisine|restaurant|brand)|thai (?:food|cuisine|restaurant)/gi,
    " ",
  );
  const sentences = text.split(/(?<=[.!?])\s+|\n+|•|·|;|\u2022/);
  for (const sentence of sentences) {
    for (const [re, name] of LANGS) {
      if (!re.test(sentence) || OPTIONAL_RE.test(sentence)) continue;
      const lang = re.source;
      const near = new RegExp(String.raw`\b${NEED_BEFORE}\b[^.]{0,40}?${lang}|${lang}[^.]{0,25}?\b${NEED_AFTER}\b|\bmust\b[^.]{0,20}?${lang}`, "i");
      if (near.test(sentence)) return `Requires ${name}`;
    }
  }
  return null;
}

// ─── 6. Salary text ────────────────────────────────────────────────────────────

export interface ParsedSalary {
  /** Per month, rounded. */
  min?: number;
  max?: number;
  currency: "MYR" | "other";
  period: "hour" | "day" | "week" | "month" | "year";
}

const PERIOD_MULT = {
  hour: 176,
  day: 22,
  week: 4.33,
  month: 1,
  year: 1 / 12,
} as const;

/** "RM 4,000-5,000 a month", "MYR 60K a year", "RM20/hr" → monthly min/max. null when no number. */
export function parseSalaryString(s: string | null | undefined): ParsedSalary | null {
  if (!s) return null;
  const text = s.replace(/\u2013|\u2014/g, "-");
  const nums = [...text.matchAll(/(\d+(?:[.,]\d+)*)\s*(k|K|mil|m\b)?/g)]
    .map((m) => {
      let n = Number(m[1].replace(/,(?=\d{3}\b)/g, "").replace(/,/g, "."));
      if (!Number.isFinite(n)) return NaN;
      const unit = (m[2] ?? "").toLowerCase();
      if (unit === "k") n *= 1000;
      else if (unit === "mil" || unit === "m") n *= 1_000_000;
      return n;
    })
    .filter((n) => Number.isFinite(n) && n > 0);
  if (!nums.length) return null;
  const t = text.toLowerCase();
  const currency = /\b(?:rm|myr)\b|ringgit/.test(t) || !/(?:sgd|s\$|usd|us\$|\$|eur|€|£|gbp|idr|php|thb|aud|inr|¥|jpy)/.test(t) ? "MYR" : "other";
  let period: ParsedSalary["period"] | undefined = /\b(?:hour|hr|hourly)s?\b|\/h\b/.test(t)
    ? "hour"
    : /\b(?:day|daily)\b/.test(t)
      ? "day"
      : /\bweek(?:ly)?\b/.test(t)
        ? "week"
        : /\b(?:month|monthly|mth|mo)\b|\/m\b|per month/.test(t)
          ? "month"
          : /\b(?:year|yearly|yr|annum|annual(?:ly)?|p\.?a\.?)\b/.test(t)
            ? "year"
            : undefined;
  const [a, b] = nums;
  period ??= Math.max(a, b ?? 0) > 30000 ? "year" : "month";
  const mult = PERIOD_MULT[period];
  const lo = Math.round(Math.min(a, b ?? a) * mult);
  const hi = Math.round(Math.max(a, b ?? a) * mult);
  return { min: lo, max: b !== undefined ? hi : undefined, currency, period };
}

// ─── 3. Job boards ─────────────────────────────────────────────────────────────

const JOB_BOARD_NAME_RE = /\b(?:foundit|monster\.?com|jobstreet|jobstore|maukerja|hiredly|jobsdb|indeed|glassdoor|jora|wobb|ricebowl)\b/i;
const JOB_BOARD_DOMAINS = [
  "foundit.my",
  "foundit.in",
  "foundit.sg",
  "monster.com",
  "jobstreet.com",
  "jobstreet.com.my",
  "jobstore.com",
  "maukerja.my",
  "hiredly.com",
  "jobsdb.com",
  "indeed.com",
  "glassdoor.com",
  "jora.com",
  "wobb.my",
  "ricebowl.my",
  "linkedin.com",
  "facebook.com",
  "instagram.com",
  "google.com",
];

/** Employer name is a job board (foundit, JobStreet, Jobstore, Maukerja, Hiredly…), not the real employer. */
export function isJobBoard(name: string): boolean {
  return JOB_BOARD_NAME_RE.test(name);
}

export function isJobBoardDomain(url: string | undefined): boolean {
  const host = url ? hostOf(url) : null;
  if (!host) return false;
  const d = baseDomain(host);
  return JOB_BOARD_DOMAINS.some((b) => d === b || d.endsWith(`.${b}`) || b.startsWith(`${d.split(".")[0]}.`));
}

// ─── 2. Big brand signals ──────────────────────────────────────────────────────

const MNC_TEXT_RE =
  /\b(?:multinational|multi-national|\bMNC\b|fortune (?:500|global 500)|global leader|world'?s (?:largest|leading|biggest)|listed on (?:bursa|the main market|nyse|nasdaq|lse|sgx)|publicly[- ]listed|public[- ]listed|operations? in (?:over |more than )?\d{2,3}\+? countries|(?:offices|presence) in (?:over |more than )?\d{2,3}\+? countries|across \d{2,3}\+? countries|in \d{2,3}\+? countries)\b/i;
const STAFF_RE = /\b(\d{1,3}(?:[,.]\d{3})+|\d{3,})\s*\+?\s*(?:employees|staff|people|team members|professionals)\b/gi;

/** Multinational / 500+ staff signal from the employer name (public-listed "Berhad") or the job description. */
export function bigBrandSignal(employerName: string, description: string): string | null {
  if (/\b(?:berhad|bhd\.?)\s*$/i.test(employerName.trim()) && !/\bsdn\.?\s*bhd\.?/i.test(employerName)) return "public-listed (Berhad)";
  const m = description.match(MNC_TEXT_RE);
  if (m) return `"${m[0]}" in the job post`;
  for (const s of description.matchAll(STAFF_RE)) {
    const n = Number(s[1].replace(/[,.]/g, ""));
    if (n >= 500) return `${n.toLocaleString("en-MY")}+ staff in the job post`;
  }
  return null;
}

// ─── 4. Enrichment matching ────────────────────────────────────────────────────

const NAME_STOPWORDS = new Set([
  "malaysia",
  "m",
  "sdn",
  "bhd",
  "berhad",
  "the",
  "and",
  "of",
  "group",
  "holdings",
  "holding",
  "company",
  "co",
  "corporation",
  "corp",
  "international",
  "intl",
  "global",
  "asia",
  "pacific",
  "apac",
  "services",
  "service",
  "solutions",
  "enterprise",
  "enterprises",
  "resources",
  "trading",
  "plc",
  "ltd",
  "limited",
  "inc",
  "llc",
  "pte",
  "my",
  "kl",
  "kuala",
  "lumpur",
  "&",
]);

const alnum = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "");

/** Significant name tokens: "Kopi Labs (M) Sdn. Bhd." → ["kopi", "labs"]. */
export function nameTokens(name: string): string[] {
  const all = cleanCompanyName(name)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/['’]/g, "")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const sig = all.filter((t) => !NAME_STOPWORDS.has(t));
  return sig.length ? sig : all;
}

function tokenHit(token: string, text: string, words: Set<string>): boolean {
  if (token.length <= 2) return words.has(token) || text === token;
  return text.includes(token);
}

/** Share of the company's tokens found in a text (0–1). */
export function tokenMatch(name: string, text: string): number {
  const tokens = nameTokens(name);
  if (!tokens.length) return 0;
  const words = new Set(
    text
      .toLowerCase()
      .normalize("NFKD")
      .split(/[^a-z0-9]+/)
      .filter(Boolean),
  );
  const flat = alnum(text);
  return tokens.filter((t) => tokenHit(t, flat, words)).length / tokens.length;
}

/** The part of a domain that names the company: "www.kopilabs.com.my" → "kopilabs". */
export function domainLabel(url: string): string {
  const host = hostOf(url);
  if (!host) return "";
  const base = baseDomain(host);
  return alnum(base.split(".")[0] ?? "");
}

export function sameDomain(a: string | undefined, b: string | undefined): boolean {
  const ha = a ? hostOf(a.includes("://") ? a : `https://${a}`) : null;
  const hb = b ? hostOf(b.includes("://") ? b : `https://${b}`) : null;
  return Boolean(ha && hb && baseDomain(ha) === baseDomain(hb));
}

export const emailDomain = (email: string) => email.split("@")[1]?.toLowerCase() ?? "";

export interface WebsiteMatch {
  ok: boolean;
  confidence?: "High" | "Medium";
  reason: string;
}

/**
 * Accept a website only when it is the employer_website JSearch gave, or its domain (≥ 70 % of the
 * name's tokens, the whole name, or its initials) or page title (≥ 70 %) matches the company name.
 */
export function websiteMatch(company: string, website: string | undefined, employerWebsite: string | undefined, pageTitle?: string): WebsiteMatch {
  if (!website || !hostOf(website)) return { ok: false, reason: "no website" };
  if (isJobBoardDomain(website))
    return {
      ok: false,
      reason: `${hostOf(website)} is a job board / social site, not the company`,
    };
  if (employerWebsite && sameDomain(website, employerWebsite))
    return {
      ok: true,
      confidence: "High",
      reason: "employer website from the job post",
    };
  const label = domainLabel(website);
  const tokens = nameTokens(company);
  const joined = tokens.join("");
  const domainScore = tokenMatch(company, label);
  if (label && (domainScore >= 0.7 || label === joined || (joined.length >= 4 && label.includes(joined)))) {
    return {
      ok: true,
      confidence: "High",
      reason: `domain ${hostOf(website)} matches the name`,
    };
  }
  const initials = tokens.length >= 2 ? tokens.map((t) => t[0]).join("") : "";
  if (initials.length >= 2 && (label === initials || label === `${initials}my` || label === `${initials}global`)) {
    return {
      ok: true,
      confidence: "Medium",
      reason: `domain ${hostOf(website)} matches the initials`,
    };
  }
  if (pageTitle && tokenMatch(company, pageTitle) >= 0.7)
    return {
      ok: true,
      confidence: "Medium",
      reason: "page title matches the name",
    };
  return { ok: false, reason: `${hostOf(website)} doesn't match "${company}"` };
}

const PLACEHOLDER_NAMES =
  /^(?:john doe|jane doe|john smith|job opportunities|southeast asia|south east asia|learning programs?|talent acquisition|human resources?|hr department|hr team|recruitment team|hiring team|careers? team|customer service|admin(?:istrator)?|webmaster|test user)$/i;
const NOT_A_PERSON_RE =
  /\b(?:opportunit(?:y|ies)|programs?|programmes?|team|careers?|jobs?|hiring|recruit(?:ment|ing)|talent acquisition|human resources?|department|dept|southeast|asia|malaysia|admin|office|support|enquir(?:y|ies)|contact|company|sdn|bhd|berhad|group|services?|solutions|marketing|sales|learning|academy|info|customer)\b/i;

/** A real first and last name: two+ words of letters, not a placeholder or a department. */
export function isRealPersonName(name: string | undefined): boolean {
  const n = (name ?? "").replace(/\s+/g, " ").trim();
  if (!n || PLACEHOLDER_NAMES.test(n) || NOT_A_PERSON_RE.test(n)) return false;
  const words = n.split(" ").filter((w) => /^[\p{L}][\p{L}'’.-]*$/u.test(w));
  if (words.length < 2 || words.length !== n.split(" ").length) return false;
  const real = words.filter((w) => w.replace(/[^\p{L}]/gu, "").length >= 2);
  return real.length >= 2;
}

const NON_HIRING_TITLE_RE =
  /\b(?:investor relations?|\bIR\b|public relations?|\bPR\b|media relations|press officer|spokes(?:person|man|woman)|chairman|chairwoman|board (?:member|director)|non[- ]executive|shareholder|company secretary)\b/i;
const GLOBAL_PRESIDENT_RE =
  /\bpresident\b.*\b(?:group|global|worldwide|international|asia|apac|region(?:al)?)\b|\b(?:group|global|worldwide|regional)\b.*\bpresident\b/i;

/** Reason a contact's title rules them out, or null. */
export function titleProblem(title: string | undefined, company: string): string | null {
  const t = (title ?? "").trim();
  if (!t) return null;
  if (NON_HIRING_TITLE_RE.test(t)) return `title "${t}" is not a hiring role`;
  if (GLOBAL_PRESIDENT_RE.test(t)) return `title "${t}" is a global/group executive`;
  const other = t.match(/(?:\bat\b|@|\|)\s*(.+)$/i)?.[1];
  if (other && tokenMatch(company, other) < 0.5) return `title mentions another company ("${other.trim()}")`;
  return null;
}

export interface ValidatedEnrichment {
  enrich: CompanyEnrichment;
  confidence: MatchConfidence;
  needsCheck: boolean;
}

/**
 * Re-check what enrichment found against the matching rules. Works on the original findings
 * (`enrich.found`) so it can be re-run with new rules without new API calls.
 */
export function validateEnrichment(company: string, e: CompanyEnrichment, employerWebsite: string | undefined): ValidatedEnrichment {
  const f = e.found ?? {
    website: e.website,
    emails: e.emails,
    person: e.person,
    phone: e.phone,
    address: e.address,
    mapsUrl: e.mapsUrl,
    inbox: e.inbox,
  };
  const checks: string[] = [];
  const m = websiteMatch(company, f.website, employerWebsite, f.siteTitle);
  const website = m.ok ? f.website : undefined;
  const domain = website ? baseDomain(hostOf(website) ?? "") : undefined;
  checks.push(m.ok ? `Website ✓ ${m.reason}` : `Website ✗ ${m.reason} — needs check`);

  // Places data (phone, address, map): only when the place name matched, or (older runs without it) the website was accepted.
  const placeOk = f.placeName ? tokenMatch(company, f.placeName) >= 0.7 : Boolean(website);
  if (f.placeName && !placeOk) checks.push(`Google Places ✗ "${f.placeName}" is another business`);

  // Emails: same domain as the accepted website; free-mail only if it was on that website (never a person's).
  const personEmail = f.person?.email?.toLowerCase();
  const emails = website
    ? rankJobEmails(f.emails).filter((x) => {
        const d = emailDomain(x);
        if (domain && (d === domain || d.endsWith(`.${domain}`))) return true;
        return FREE_MAIL_DOMAINS.has(d) && x !== personEmail;
      })
    : [];
  const dropped = f.emails.length - emails.length;
  if (dropped > 0) checks.push(`Emails ✗ ${dropped} on another domain dropped`);

  // Decision maker: company-domain email, hiring title, real name.
  let person: CompanyPerson | undefined = f.person;
  if (person) {
    const d = person.email ? emailDomain(person.email) : "";
    const why = !isRealPersonName(person.name)
      ? `"${person.name}" is not a real person's name`
      : !person.email
        ? "no email"
        : !domain || !(d === domain || d.endsWith(`.${domain}`))
          ? `email ${person.email} is not on the company domain`
          : titleProblem(person.title, company);
    if (why) {
      checks.push(`Contact ✗ ${person.name}: ${why}`);
      person = undefined;
    } else checks.push(`Contact ✓ ${person.name}`);
  }

  const inbox = emails.find((x) => x !== person?.email && jobEmailRank(x) !== 1);
  const phone = placeOk ? f.phone : undefined;
  const hasEmail = Boolean(person?.email || emails.length);
  const confidence: MatchConfidence = !website ? "Low" : m.confidence === "High" ? (hasEmail ? "High" : phone ? "Medium" : "Low") : hasEmail ? "Medium" : "Low";

  return {
    needsCheck: !website,
    confidence,
    enrich: {
      ...e,
      found: f,
      website,
      phone,
      address: placeOk ? f.address : undefined,
      mapsUrl: placeOk ? f.mapsUrl : undefined,
      emails: [...new Set([...(person?.email ? [person.email] : []), ...emails])],
      inbox,
      person,
      checks,
    },
  };
}

/** Labels that are never enriched. */
export const NEVER_ENRICH: CompanyLabel[] = ["Job board"];
