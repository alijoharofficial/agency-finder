import "server-only";
import robotsParser from "robots-parser";
import { USER_AGENT } from "@/lib/config";
import type { EmailInfo, Socials } from "@/lib/types";
import {
  classifyEmail,
  extractEmails,
  extractLinks,
  extractSocials,
  findContactLinks,
  sortEmails,
  type LinkInfo,
} from "./extract";

const PAGE_TIMEOUT_MS = 8000;
const MAX_PAGES_PER_SITE = 5;
const MAX_BYTES = 1_500_000;
const FIXED_PATHS = ["/contact", "/contact-us", "/about", "/about-us"];

export interface ScanResult {
  emails: EmailInfo[];
  socials: Socials;
  pagesFetched: number;
  state: "done" | "failed" | "blocked";
  note?: string;
}

interface FetchedPage {
  url: string;
  html: string;
}

async function fetchHtml(url: string): Promise<FetchedPage | null> {
  try {
    const res = await fetch(url, {
      redirect: "follow",
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
        "Accept-Language": "en-MY,en;q=0.9,ms;q=0.8",
      },
      signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) {
      await res.body?.cancel();
      return null;
    }
    const type = res.headers.get("content-type") ?? "";
    if (!/text\/html|application\/xhtml/i.test(type)) {
      await res.body?.cancel();
      return null; // skip non-HTML
    }
    const html = await readCapped(res, MAX_BYTES);
    return { url: res.url || url, html };
  } catch {
    return null;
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
      await reader.cancel();
      break;
    }
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(Buffer.concat(chunks));
}

type RobotsChecker = (url: string) => boolean;

async function loadRobots(origin: string): Promise<RobotsChecker> {
  const robotsUrl = `${origin}/robots.txt`;
  try {
    const res = await fetch(robotsUrl, {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(5000),
      redirect: "follow",
      cache: "no-store",
    });
    if (!res.ok) return () => true; // no robots.txt → allowed
    const txt = (await readCapped(res, 200_000)).slice(0, 200_000);
    const robots = robotsParser(robotsUrl, txt);
    return (url: string) => robots.isAllowed(url, USER_AGENT) !== false;
  } catch {
    return () => true;
  }
}

/** Crawl a website's homepage + likely contact pages and collect emails/socials. */
export async function scanWebsite(website: string): Promise<ScanResult> {
  let start: URL;
  try {
    start = new URL(website);
  } catch {
    return { emails: [], socials: {}, pagesFetched: 0, state: "failed", note: "Invalid URL" };
  }

  const allowed = await loadRobots(start.origin);
  if (!allowed(start.toString())) {
    return { emails: [], socials: {}, pagesFetched: 0, state: "blocked", note: "Disallowed by robots.txt" };
  }

  const home = await fetchHtml(start.toString());
  if (!home) {
    return { emails: [], socials: {}, pagesFetched: 0, state: "failed", note: "Homepage unreachable or not HTML" };
  }

  const finalOrigin = new URL(home.url).origin;
  const robotsFinal = finalOrigin === start.origin ? allowed : await loadRobots(finalOrigin);

  const homeLinks = extractLinks(home.html, home.url);
  const candidates = [
    ...findContactLinks(homeLinks, home.url),
    ...FIXED_PATHS.map((p) => `${finalOrigin}${p}`),
  ];
  const seen = new Set([normaliseForSeen(home.url)]);
  const extra: string[] = [];
  for (const c of candidates) {
    const key = normaliseForSeen(c);
    if (seen.has(key)) continue;
    seen.add(key);
    if (!robotsFinal(c)) continue;
    extra.push(c);
    if (extra.length >= MAX_PAGES_PER_SITE - 1) break;
  }

  const pages: FetchedPage[] = [home];
  const fetched = await Promise.all(extra.map(fetchHtml));
  for (const p of fetched) if (p) pages.push(p);

  const emailSet = new Set<string>();
  const links: LinkInfo[] = [...homeLinks];
  for (const p of pages) {
    for (const e of extractEmails(p.html)) emailSet.add(e);
    if (p !== home) links.push(...extractLinks(p.html, p.url));
  }

  const emails = sortEmails(
    [...emailSet].map((address) => ({ address, type: classifyEmail(address, home.url), mxValid: null })),
  ).slice(0, 10);

  return {
    emails,
    socials: extractSocials(links),
    pagesFetched: pages.length,
    state: "done",
    note: emails.length ? undefined : "No email found",
  };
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
