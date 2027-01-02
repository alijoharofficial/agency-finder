// Pure helpers for finding people (name + title) on company pages and working out the
// company's email format. No network; unit tested.
import type { EmailPattern, Person } from "@/lib/types";
import { EMAIL_PATTERNS } from "@/lib/types";
import { htmlToLines, isGenericEmail, jsonLdBlocks } from "./extract";

export const TITLE_RE =
  /\b(?:co[- ]?founder|founder|owner|ceo|chief [a-z]+ officer|c[eomft]o|managing director|managing partner|executive director|director|general manager|head of [a-z&/ ]{3,30}|partner|principal|president|vice president|vp of [a-z ]+|country manager|country head|business director|growth lead|(?:digital |performance )?marketing (?:manager|director|lead)|hr manager|human resources (?:manager|director|lead)|talent acquisition(?: [a-z]+)?|recruiter|recruitment manager|people (?:&|and) culture (?:manager|lead|director))\b/i;

/**
 * Seniority rank for decision-makers (lower is better). Covers Founder / Co-founder / CEO /
 * Managing Director / Director / Head of Growth / Head of Performance / Head of Digital.
 */
export function titleRank(title: string): number {
  const t = title.toLowerCase();
  if (/\b(?:co[- ]?founder|founder|owner)\b/.test(t)) return 0;
  if (/\b(?:ceo|chief executive|managing director|managing partner|president|principal)\b/.test(t) || /\bmd\b/.test(t)) return 1;
  if (/\bhead of (?:growth|performance|digital)/.test(t)) return 2;
  if (/\b(?:director|country (?:manager|head))\b/.test(t) && !/\b(?:art|creative|design|account|technical|associate)\b/.test(t)) return 2;
  if (/\b(?:chief [a-z]+ officer|c[omft]o|general manager|head of|partner|vice president|vp)\b/.test(t)) return 3;
  if (/\bdirector\b/.test(t)) return 4; // creative/art/account directors
  return 9;
}

export function isDecisionMakerTitle(title: string): boolean {
  return titleRank(title) <= 3;
}

const HONORIFIC = /^(?:(?:tan sri|dato'? ?sri|datuk seri|dato'?|datin|datuk|tun|tuan|puan|encik|en\.?|pn\.?|cik|dr\.?|ir\.?|ts\.?|mr\.?|mrs\.?|ms\.?|miss|prof\.?|haji|hajah|hj\.?)\s+)+/i;
const CONNECTORS = new Set(["bin", "binti", "bt", "bte", "b.", "a/l", "a/p", "al", "van", "der", "de", "da", "del", "von", "le"]);
const NOT_NAME = new Set(
  (
    "our team meet the about us contact services service marketing agency digital media sdn bhd plt berhad read more home " +
    "malaysia kuala lumpur selangor petaling jaya company group studio creative solutions privacy policy terms copyright " +
    "follow get started learn view profile linkedin email call leadership management board directors executive founder " +
    "co-founder ceo director head growth performance social seo ads advertising branding design strategy brand clients client " +
    "work works case studies blog news careers career join hiring with by and of for to in on at from partner partners " +
    "office manager officer chief managing general business development senior junior lead account content our people"
  ).split(" "),
);

/** Strip honorifics; return the cleaned name if it looks like a person's name, else null. */
export function cleanPersonName(raw: string): string | null {
  let s = raw.replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, " ").trim();
  s = s.replace(/^[-–—•·|:,\s]+|[-–—•·|:,.\s]+$/g, "");
  s = s.replace(HONORIFIC, "").trim();
  if (s.length < 4 || s.length > 48) return null;
  if (/[\d@#/\\()[\]{}?!;:"“”]/.test(s.replace(/\ba\/[lp]\b/gi, ""))) return null;
  const tokens = s.split(" ");
  if (tokens.length < 2 || tokens.length > 6) return null;
  let words = 0;
  for (const t of tokens) {
    const lower = t.toLowerCase();
    if (CONNECTORS.has(lower)) continue;
    if (NOT_NAME.has(lower.replace(/[.,']/g, ""))) return null;
    if (!/^(?:[A-Z][a-zA-Z'’.-]*|[A-Z]{2,})$/.test(t)) return null;
    words++;
  }
  if (words < 2 && !tokens.some((t) => CONNECTORS.has(t.toLowerCase()))) return null;
  // Title-case all-caps names: "AISYAH RAHMAN" → "Aisyah Rahman"
  return tokens.map((t) => (/^[A-Z]{2,}$/.test(t) ? t[0] + t.slice(1).toLowerCase() : t)).join(" ");
}

function cleanTitle(raw: string, titleRe: RegExp = TITLE_RE): string | null {
  const t = raw.replace(/\s+/g, " ").replace(/^[-–—•·|:,\s]+|[-–—•·|:,\s.]+$/g, "").trim();
  if (!t || t.length > 70 || !titleRe.test(t)) return null;
  return t;
}

/** People with titles found on a page: JSON-LD Person, "Name – Title" lines, name/title on adjacent lines, "founded by Name". */
export function extractPeople(html: string, titleRe: RegExp = TITLE_RE): Person[] {
  const found = new Map<string, Person>();
  const add = (name: string | null, title: string | null) => {
    if (!name || !title) return;
    const key = name.toLowerCase();
    const prev = found.get(key);
    if (!prev || titleRank(title) < titleRank(prev.title)) found.set(key, { name, title, source: "website" });
  };

  // 1. JSON-LD Person objects
  for (const block of jsonLdBlocks(html)) {
    const visit = (v: unknown, depth = 0) => {
      if (!v || typeof v !== "object" || depth > 10) return;
      if (Array.isArray(v)) return v.forEach((x) => visit(x, depth + 1));
      const o = v as Record<string, unknown>;
      const type = String(o["@type"] ?? "");
      if (/person/i.test(type) && typeof o.name === "string") {
        add(cleanPersonName(o.name), typeof o.jobTitle === "string" ? cleanTitle(o.jobTitle, titleRe) : null);
      }
      for (const val of Object.values(o)) visit(val, depth + 1);
    };
    visit(block);
  }

  // 2. Text lines
  const lines = htmlToLines(html);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.length > 100 || !titleRe.test(line)) continue;
    // "Aisyah Rahman – Founder & CEO", "Aisyah Rahman, CEO", "CEO: Aisyah Rahman"
    const parts = line.split(/\s+[-–—|]\s+|,\s+|:\s+/);
    if (parts.length >= 2) {
      for (let a = 0; a < parts.length; a++) {
        const name = cleanPersonName(parts[a]);
        if (!name) continue;
        const title = cleanTitle(parts.filter((_, b) => b !== a).join(", "), titleRe);
        if (title) {
          add(name, title);
          break;
        }
      }
      continue;
    }
    const title = cleanTitle(line, titleRe);
    if (!title) continue;
    // Name on the line just above (most team cards) or just below.
    const above = i > 0 ? cleanPersonName(lines[i - 1]) : null;
    const below = i + 1 < lines.length ? cleanPersonName(lines[i + 1]) : null;
    add(above ?? below, title);
  }

  // 3. "founded by Aisyah Rahman" / "founder, Aisyah Rahman"
  const text = lines.join(" ");
  for (const m of text.matchAll(/\b(?:co-?)?founded (?:in \d{4} )?by ([A-Z][\w'’.-]+(?: (?:bin|binti|a\/l|a\/p|[A-Z][\w'’.-]+)){1,4})/g)) {
    add(cleanPersonName(m[1]), "Founder");
  }

  return [...found.values()].sort((a, b) => titleRank(a.title) - titleRank(b.title)).slice(0, 12);
}

const strip = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s-]/g, "")
    .replace(/-/g, "");

/** first/last name for email patterns. Malay patronymics ("bin …") and honorifics are dropped. */
export function splitName(name: string): { first: string; last?: string } | null {
  const cleaned = name.replace(HONORIFIC, "").split(/\s+(?:bin|binti|bt|bte|b\.|a\/l|a\/p)\s+/i)[0];
  const tokens = strip(cleaned).split(/\s+/).filter(Boolean);
  if (!tokens.length) return null;
  return { first: tokens[0], last: tokens.length > 1 ? tokens[tokens.length - 1] : undefined };
}

export function applyPattern(pattern: EmailPattern, name: string, domain: string): string | null {
  const n = splitName(name);
  if (!n) return null;
  const { first, last } = n;
  const needsLast = /\{last\}|\{l\}/.test(pattern);
  if (needsLast && !last) return null;
  const local = pattern
    .replace("{first}", first)
    .replace("{last}", last ?? "")
    .replace("{f}", first[0])
    .replace("{l}", last?.[0] ?? "");
  return local ? `${local}@${domain.toLowerCase()}` : null;
}

/** Which patterns turn this name into this email (empty when none). */
export function patternsFor(name: string, email: string): EmailPattern[] {
  const domain = email.slice(email.lastIndexOf("@") + 1);
  return EMAIL_PATTERNS.filter((p) => applyPattern(p, name, domain) === email.toLowerCase());
}

export interface PatternGuess {
  pattern: EmailPattern;
  /** "matched": a named person's email fits the pattern; "shape": guessed from email shapes only. */
  basis: "matched" | "shape";
}

/**
 * Infer the company email format from personal (non-role) emails on the company domain,
 * matched against people's names where possible.
 */
export function inferPattern(emails: string[], people: { name: string }[], domain?: string): PatternGuess | null {
  const personal = emails
    .map((e) => e.toLowerCase())
    .filter((e) => !isGenericEmail(e) && (!domain || e.endsWith(`@${domain}`)));
  if (!personal.length) return null;

  const votes = new Map<EmailPattern, number>();
  for (const e of personal) {
    for (const p of people) {
      // "{first}" also fits "{first}{l}"-style collisions; prefer the more specific pattern
      for (const pat of patternsFor(p.name, e)) votes.set(pat, (votes.get(pat) ?? 0) + (pat === "{first}" ? 1 : 2));
    }
  }
  if (votes.size) {
    const best = [...votes.entries()].sort((a, b) => b[1] - a[1])[0][0];
    return { pattern: best, basis: "matched" };
  }

  // No name match: guess from the shape of the local parts.
  const locals = personal.map((e) => e.slice(0, e.indexOf("@")));
  if (locals.some((l) => /^[a-z]+\.[a-z]+$/.test(l))) return { pattern: "{first}.{last}", basis: "shape" };
  if (locals.some((l) => /^[a-z]+_[a-z]+$/.test(l))) return { pattern: "{first}_{last}", basis: "shape" };
  if (locals.some((l) => /^[a-z]\.[a-z]{2,}$/.test(l))) return { pattern: "{f}.{last}", basis: "shape" };
  if (locals.every((l) => /^[a-z]{3,12}$/.test(l))) return { pattern: "{first}", basis: "shape" };
  return null;
}

/** Attach website emails to the people they belong to (by pattern match). */
export function matchPeopleEmails(people: Person[], emails: string[]): Person[] {
  return people.map((p) => {
    if (p.email) return p;
    const hit = emails.find((e) => !isGenericEmail(e) && patternsFor(p.name, e).length > 0);
    return hit ? { ...p, email: hit } : p;
  });
}
