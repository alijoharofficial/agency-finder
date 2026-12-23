import "server-only";
import { config } from "@/lib/config";
import { cleanPersonName, TITLE_RE, titleRank } from "@/lib/crawler/people";
import { ProviderError, readJson, TIMEOUT_MS } from "./common";

// Serper (Google search API). We only read search RESULTS for linkedin.com/in pages —
// LinkedIn itself is never fetched.

export interface SerperPerson {
  name: string;
  title: string;
  linkedin: string;
}

const LEGAL = /\b(?:sdn\.?\s*bhd\.?|bhd\.?|berhad|plt|llp|pte\.?\s*ltd\.?|ltd\.?|inc\.?|co\.|\(m\)|\(malaysia\)|malaysia|enterprise|resources|ventures)\b/gi;
const GENERIC_WORDS = new Set(["digital", "marketing", "agency", "media", "creative", "studio", "the", "and", "group", "solutions", "advertising", "social", "global", "asia"]);

export function coreName(agencyName: string): string {
  return agencyName.replace(LEGAL, " ").replace(/[^\p{L}\p{N}&' ]+/gu, " ").replace(/\s+/g, " ").trim();
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** Does this text mention the agency? Whole core name, or all its distinctive words. */
export function mentionsAgency(text: string, agencyName: string): boolean {
  const t = ` ${norm(text)} `;
  const core = norm(coreName(agencyName));
  if (!core) return false;
  if (t.includes(` ${core} `)) return true;
  const distinctive = core.split(" ").filter((w) => w.length >= 3 && !GENERIC_WORDS.has(w));
  if (!distinctive.length) return false;
  return distinctive.every((w) => t.includes(` ${w} `)) || t.includes(` ${core.replace(/ /g, "")} `);
}

export function serperQuery(agencyName: string): string {
  return `"${coreName(agencyName) || agencyName}" (founder OR CEO OR "managing director" OR director) site:linkedin.com/in`;
}

interface OrganicResult {
  title?: string;
  link?: string;
  snippet?: string;
}

/** Turn Serper organic results into people who clearly work at this agency, best title first. */
export function parseSerperResults(json: unknown, agencyName: string): SerperPerson[] {
  const organic = ((json as { organic?: OrganicResult[] })?.organic ?? []).filter((r) => r.title && r.link);
  const out: SerperPerson[] = [];
  for (const r of organic) {
    let link: URL;
    try {
      link = new URL(r.link!);
    } catch {
      continue;
    }
    if (!/(^|\.)linkedin\.com$/.test(link.hostname) || !/^\/in\/[^/]+/.test(link.pathname)) continue;
    const title = r.title!.replace(/\s*[|\-–]\s*LinkedIn\s*$/i, "").trim();
    const text = `${title} ${r.snippet ?? ""}`;
    if (!mentionsAgency(text, agencyName)) continue;
    const parts = title.split(/\s+[-–|]\s+/);
    const name = cleanPersonName(parts[0] ?? "");
    if (!name) continue;
    const jobTitle =
      parts.slice(1).find((p) => TITLE_RE.test(p) && !mentionsAgency(p, agencyName)) ??
      (text.match(new RegExp(`(?:${TITLE_RE.source})(?:\\s*(?:&|and|/)\\s*(?:${TITLE_RE.source}))?`, "i"))?.[0] ?? "");
    if (!jobTitle) continue;
    const cleanTitle = jobTitle.replace(/\s+at\s+.*$/i, "").trim();
    out.push({ name, title: cleanTitle.charAt(0).toUpperCase() + cleanTitle.slice(1), linkedin: `https://www.linkedin.com${link.pathname.replace(/\/+$/, "")}` });
  }
  const seen = new Set<string>();
  return out
    .filter((p) => (seen.has(p.name.toLowerCase()) ? false : (seen.add(p.name.toLowerCase()), true)))
    .sort((a, b) => titleRank(a.title) - titleRank(b.title));
}

export async function serperSearch(agencyName: string): Promise<SerperPerson[]> {
  const json = await serperRaw(serperQuery(agencyName));
  return parseSerperResults(json, agencyName);
}

export async function serperRaw(q: string, num = 10): Promise<unknown> {
  const res = await fetch("https://google.serper.dev/search", {
    method: "POST",
    headers: { "X-API-KEY": config.serperApiKey, "Content-Type": "application/json" },
    body: JSON.stringify({ q, gl: "my", hl: "en", num }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  const json = await readJson(res);
  if (!res.ok) {
    const msg = (json as { message?: string; text?: string }).message ?? (json as { text?: string }).text ?? `HTTP ${res.status}`;
    throw new ProviderError("serper", res.status, `Serper ${res.status}: ${msg}`);
  }
  return json;
}
