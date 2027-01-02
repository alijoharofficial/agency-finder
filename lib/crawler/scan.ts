import "server-only";
import robotsParser from "robots-parser";
import { BOT_TOKEN, BROWSER_HEADERS } from "@/lib/config";
import type { EmailInfo, Person, SiteInfo, Socials } from "@/lib/types";
import {
  baseDomain,
  classifyEmail,
  detectSignals,
  extractEmails,
  extractLinks,
  extractSocials,
  findContactLinks,
  hostOf,
  sortEmails,
  type LinkInfo,
} from "./extract";
import { extractPeople, inferPattern, matchPeopleEmails } from "./people";

const PAGE_TIMEOUT_MS = 10_000;
const SITE_BUDGET_MS = 28_000;
const MAX_PAGES_PER_SITE = 6;
const MAX_BYTES = 1_500_000;
export const FIXED_PATHS = ["/contact", "/contact-us", "/hubungi-kami", "/about", "/about-us", "/team", "/our-team"];

export interface ScanResult {
  emails: EmailInfo[];
  socials: Socials;
  people: Person[];
  site: SiteInfo;
  state: "done" | "failed" | "blocked";
  /** Short reason shown in the Email column when no email was found. */
  note?: string;
}

type FetchOutcome =
  | { ok: true; url: string; html: string; status: number }
  | { ok: false; status?: number; error: "timeout" | "dns" | "network" | "tls" | "http" | "not-html"; detail?: string };

async function fetchHtml(url: string, timeoutMs: number): Promise<FetchOutcome> {
  try {
    const res = await fetch(url, {
      redirect: "follow",
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(Math.max(1000, timeoutMs)),
      cache: "no-store",
    });
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return { ok: false, status: res.status, error: "http" };
    }
    const type = res.headers.get("content-type") ?? "";
    if (type && !/text\/html|application\/xhtml|text\/plain/i.test(type)) {
      await res.body?.cancel().catch(() => {});
      return { ok: false, status: res.status, error: "not-html", detail: type };
    }
    const html = await readCapped(res, MAX_BYTES);
    return { ok: true, url: res.url || url, html, status: res.status };
  } catch (err) {
    const e = err as Error & { cause?: { code?: string } };
    const code = e.cause?.code ?? "";
    if (e.name === "TimeoutError" || e.name === "AbortError") return { ok: false, error: "timeout" };
    if (code === "ENOTFOUND" || code === "EAI_AGAIN") return { ok: false, error: "dns", detail: code };
    if (/CERT|SSL|TLS/i.test(code) || /certificate|ssl|tls/i.test(e.cause ? String(e.cause) : e.message)) return { ok: false, error: "tls", detail: code };
    return { ok: false, error: "network", detail: code || e.message };
  }
}

async function readCapped(res: Response, max: number): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
    if (total >= max) {
      await reader.cancel().catch(() => {});
      break;
    }
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(Buffer.concat(chunks));
}

type RobotsChecker = (url: string) => boolean;

async function loadRobots(origin: string): Promise<RobotsChecker> {
  const robotsUrl = `${origin}/robots.txt`;
  try {
    const res = await fetch(robotsUrl, { headers: BROWSER_HEADERS, signal: AbortSignal.timeout(4000), redirect: "follow", cache: "no-store" });
    if (!res.ok) return () => true; // no robots.txt → allowed
    const txt = (await readCapped(res, 200_000)).slice(0, 200_000);
    const robots = robotsParser(robotsUrl, txt);
    return (url: string) => robots.isAllowed(url, BOT_TOKEN) !== false;
  } catch {
    return () => true;
  }
}

/** Homepage URLs to try: as given, https, www ↔ non-www, then plain http. */
/** Homepage <title> (or og:site_name), entity-decoded, max 200 chars. */
function decodeTitle(html: string): string | undefined {
  const raw = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? html.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)/i)?.[1];
  if (!raw) return undefined;
  const t = raw
    .replace(/&amp;/g, "&")
    .replace(/&#0?39;|&apos;|&rsquo;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, " ")
    .trim();
  return t ? t.slice(0, 200) : undefined;
}

export function homepageVariants(website: string): string[] {
  let u: URL;
  try {
    u = new URL(website);
  } catch {
    return [];
  }
  const host = u.hostname;
  const alt = host.startsWith("www.") ? host.slice(4) : `www.${host}`;
  const path = u.pathname + u.search;
  const list = [u.toString(), `https://${host}${path}`, `https://${alt}${path}`, `http://${host}${path}`, `http://${alt}${path}`];
  return [...new Set(list)];
}

function failureReason(o: Extract<FetchOutcome, { ok: false }>): { reason: string; state: "failed" | "blocked" } {
  if (o.error === "http") {
    if (o.status === 401 || o.status === 403 || o.status === 429) return { reason: `blocked ${o.status}`, state: "blocked" };
    return { reason: `site error HTTP ${o.status}`, state: "failed" };
  }
  if (o.error === "timeout") return { reason: "timeout", state: "failed" };
  if (o.error === "dns") return { reason: "domain not found", state: "failed" };
  if (o.error === "tls") return { reason: "SSL certificate error", state: "failed" };
  if (o.error === "not-html") return { reason: "website is not an HTML page", state: "failed" };
  return { reason: "site unreachable", state: "failed" };
}

/**
 * Crawl a website's homepage + likely contact/about/team pages (max 6 pages, 10 s each) and
 * collect emails, socials, named people and lead-score signals.
 */
export interface ScanOptions {
  /** Titles that count as a named person (default: business roles; Property Agent Finder passes realtor titles). */
  titleRe?: RegExp;
  /** Called with each fetched page (same domain) so a caller can read its own signals. */
  inspect?: (html: string, url: string) => void;
  /** Extra same-site paths to try after the homepage's own contact links (Property Agent Finder). Default none. */
  extraPaths?: string[];
}

export async function scanWebsite(website: string, opts: ScanOptions = {}): Promise<ScanResult> {
  const started = Date.now();
  const left = () => SITE_BUDGET_MS - (Date.now() - started);
  const empty = (reason: string, state: "failed" | "blocked", extra: Partial<SiteInfo> = {}): ScanResult => ({
    emails: [],
    socials: {},
    people: [],
    site: { pagesChecked: [], reason, scannedAt: Date.now(), ...extra },
    state,
    note: reason,
  });

  const variants = homepageVariants(website);
  if (!variants.length) return empty("invalid website URL", "failed");

  // 1. Homepage, trying http→https and www/non-www variants on connection-level failures.
  let home: Extract<FetchOutcome, { ok: true }> | null = null;
  let lastFail: Extract<FetchOutcome, { ok: false }> = { ok: false, error: "network" };
  for (const v of variants) {
    if (left() < 3000) break;
    const o = await fetchHtml(v, Math.min(PAGE_TIMEOUT_MS, left()));
    if (o.ok) {
      home = o;
      break;
    }
    lastFail = o;
    // A real HTTP answer (403, 404, 500) or a timeout won't change on another variant — except
    // 404 on a deep link, where the bare domain may work.
    if (o.error === "timeout") break;
    if (o.error === "http" && o.status !== 404) break;
  }
  if (!home) {
    const f = failureReason(lastFail);
    return empty(f.reason, f.state, { httpStatus: lastFail.status });
  }

  const finalOrigin = new URL(home.url).origin;
  const allowed = await loadRobots(finalOrigin);
  if (!allowed(home.url)) return empty("robots.txt disallows scanning", "blocked", { httpStatus: home.status, finalUrl: home.url });

  // 2. Contact/about/team pages: links found on the homepage first, then the usual paths.
  const homeLinks = extractLinks(home.html, home.url);
  const candidates = [...findContactLinks(homeLinks, home.url), ...(opts.extraPaths ?? []).map((p) => `${finalOrigin}${p}`), ...FIXED_PATHS.map((p) => `${finalOrigin}${p}`)];
  const seen = new Set([normaliseForSeen(home.url)]);
  const extra: string[] = [];
  for (const c of candidates) {
    const key = normaliseForSeen(c);
    if (seen.has(key)) continue;
    seen.add(key);
    if (!allowed(c)) continue;
    extra.push(c);
    if (extra.length >= MAX_PAGES_PER_SITE - 1) break;
  }

  const pages: { url: string; html: string }[] = [{ url: home.url, html: home.html }];
  const pagesChecked = [home.url];
  if (left() > 2000) {
    const fetched = await Promise.all(extra.map((u) => fetchHtml(u, Math.min(PAGE_TIMEOUT_MS, left()))));
    fetched.forEach((o, i) => {
      pagesChecked.push(extra[i]);
      if (o.ok && baseDomain(hostOf(o.url) ?? "") === baseDomain(hostOf(home!.url) ?? "")) pages.push({ url: o.url, html: o.html });
    });
  }

  // 3. Extract everything.
  const emailSet = new Set<string>();
  const links: LinkInfo[] = [...homeLinks];
  const people: Person[] = [];
  const signals = { agencyKeywords: false, hiring: false, contactForm: false };
  for (const p of pages) {
    for (const e of extractEmails(p.html)) emailSet.add(e);
    const pageLinks = p === pages[0] ? homeLinks : extractLinks(p.html, p.url);
    if (p !== pages[0]) links.push(...pageLinks);
    people.push(...extractPeople(p.html, opts.titleRe));
    opts.inspect?.(p.html, p.url);
    const s = detectSignals(p.html, pageLinks);
    signals.agencyKeywords ||= s.agencyKeywords;
    signals.hiring ||= s.hiring;
    signals.contactForm ||= s.contactForm;
  }

  const emails = sortEmails(
    [...emailSet].map((address) => ({ address, type: classifyEmail(address, home!.url), mxValid: null as boolean | null })),
  ).slice(0, 15);

  // Company domain: the site's own domain when emails use it, else the most common non-free-mail
  // email domain (agencies often run a .com site with .com.my mailboxes).
  const domain = companyDomain(emails, hostOf(home.url));
  const companyEmails = emails.filter((e) => e.address.endsWith(`@${domain}`)).map((e) => e.address);
  const uniquePeople = dedupePeople(people);
  const withEmails = matchPeopleEmails(uniquePeople, companyEmails);
  const pattern = inferPattern(companyEmails, withEmails, domain);

  const reason = emails.length ? undefined : signals.contactForm ? "contact form only" : "no email on site";
  return {
    emails,
    socials: extractSocials(links),
    people: withEmails.slice(0, 10),
    site: {
      pagesChecked,
      title: decodeTitle(home.html),
      httpStatus: home.status,
      finalUrl: home.url,
      reason,
      ...signals,
      pattern: pattern?.pattern,
      scannedAt: Date.now(),
    },
    state: "done",
    note: reason,
  };
}

export function companyDomain(emails: EmailInfo[], siteHost: string | null): string {
  const site = siteHost ? baseDomain(siteHost) : "";
  if (emails.some((e) => e.type === "same-domain")) return emails.find((e) => e.type === "same-domain")!.address.split("@")[1];
  const counts = new Map<string, number>();
  for (const e of emails) if (e.type === "other") counts.set(e.address.split("@")[1], (counts.get(e.address.split("@")[1]) ?? 0) + 1);
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  return best ? best[0] : site;
}

function dedupePeople(people: Person[]): Person[] {
  const map = new Map<string, Person>();
  for (const p of people) if (!map.has(p.name.toLowerCase())) map.set(p.name.toLowerCase(), p);
  return [...map.values()];
}

function normaliseForSeen(u: string) {
  try {
    const x = new URL(u);
    return `${x.hostname.replace(/^www\./, "")}${x.pathname.replace(/\/+$/, "") || "/"}`.toLowerCase();
  } catch {
    return u;
  }
}

/** Simple promise pool. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}
