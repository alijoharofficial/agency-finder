// Property Agent Finder: read what an agent's own website publishes — site name, phone and the
// page each email appears on. Pure helpers (no network). Unit tested.
import { extractEmails } from "@/lib/crawler/extract";

/** Realtor pages checked after the links found on the homepage (max 6 pages per site in total). */
export const REALTOR_PATHS = ["/contact", "/contact-me", "/contact-us", "/about", "/about-me", "/team", "/meet-the-team", "/agents", "/our-agents"];

const decode = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&[a-z]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

function jsonLd(html: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const m of html.matchAll(/<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const v = JSON.parse(m[1].trim()) as unknown;
      const list = Array.isArray(v) ? v : (v as { "@graph"?: unknown[] })?.["@graph"] ?? [v];
      for (const x of list) if (x && typeof x === "object") out.push(x as Record<string, unknown>);
    } catch {
      /* ignore broken JSON-LD */
    }
  }
  return out;
}

const AGENT_TYPES = /RealEstateAgent|Person|LocalBusiness|Organization|ProfessionalService/i;

/** US phone as (480) 555-0101; undefined when it is not a 10-digit US number. */
export function formatUsPhone(raw: string): string | undefined {
  const d = raw.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(d)) return undefined;
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}

/** The phone the site publishes: JSON-LD telephone, then the first tel: link, then a number in the text. */
export function sitePhone(html: string): string | undefined {
  for (const j of jsonLd(html)) {
    if (typeof j.telephone === "string") {
      const p = formatUsPhone(j.telephone);
      if (p) return p;
    }
  }
  for (const m of html.matchAll(/href\s*=\s*["']tel:([^"']+)["']/gi)) {
    let v = m[1];
    try {
      v = decodeURIComponent(v);
    } catch {
      /* keep raw */
    }
    const p = formatUsPhone(v);
    if (p) return p;
  }
  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ");
  const t = text.match(/(?:\+?1[\s.-]?)?\(?\b[2-9]\d{2}\)?[\s.-]?[2-9]\d{2}[\s.-]?\d{4}\b/);
  return t ? formatUsPhone(t[0]) : undefined;
}

/** Business name the site publishes: JSON-LD name, og:site_name, then the first part of the title. */
export function siteName(html: string): string | undefined {
  for (const j of jsonLd(html)) {
    const type = String(j["@type"] ?? "");
    if (AGENT_TYPES.test(type) && typeof j.name === "string" && j.name.trim()) return decode(j.name).slice(0, 120);
  }
  const og = html.match(/<meta[^>]+property\s*=\s*["']og:site_name["'][^>]*content\s*=\s*["']([^"']+)["']/i) ?? html.match(/<meta[^>]+content\s*=\s*["']([^"']+)["'][^>]*property\s*=\s*["']og:site_name["']/i);
  if (og?.[1]?.trim()) return decode(og[1]).slice(0, 120);
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  if (!title) return undefined;
  const first = decode(title)
    .split(/\s[|–—-]\s|\s·\s/)[0]
    ?.trim();
  if (!first || /^(home|welcome|index|untitled)$/i.test(first)) return undefined;
  return first.slice(0, 120);
}

/** Emails on one page, each with the page it was published on. */
export function pageEmails(html: string, url: string): { address: string; page: string }[] {
  return extractEmails(html).map((address) => ({ address, page: url }));
}
