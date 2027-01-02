// Pure helpers (no network) for pulling contact data out of HTML. Unit tested.
import type { EmailType, Socials } from "@/lib/types";

const EMAIL_RE = /[a-z0-9](?:[a-z0-9._%+-]{0,63})@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}/gi;

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  commat: "@",
  period: ".",
  nbsp: " ",
  quot: '"',
  apos: "'",
  lt: "<",
  gt: ">",
};

export function decodeHtmlEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? m;
  });
}

/** Turn "name [at] domain [dot] com" / "name(at)domain(dot)com" / "name AT domain DOT com" into an address. */
export function deobfuscate(s: string): string {
  return s
    .replace(/\s*[\[\(\{<]\s*(?:at|@)\s*[\]\)\}>]\s*/gi, "@")
    .replace(/\s*[\[\(\{<]\s*(?:dot|\.)\s*[\]\)\}>]\s*/gi, ".")
    .replace(/([a-z0-9._%+-]+)%40([a-z0-9-]+\.[a-z]{2,})/gi, "$1@$2")
    .replace(/([a-z0-9._%+-]+)\s+(?:AT|at)\s+([a-z0-9-]+(?:\s+(?:DOT|dot)\s+[a-z0-9-]+)+)\b/g, (_m, user: string, rest: string) =>
      `${user}@${rest.replace(/\s+(?:DOT|dot)\s+/g, ".")}`,
    );
}

/** Decode Cloudflare's email protection (data-cfemail / /cdn-cgi/l/email-protection#...). */
export function decodeCfEmail(hex: string): string | null {
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length < 4 || hex.length % 2) return null;
  const key = parseInt(hex.slice(0, 2), 16);
  let out = "";
  for (let i = 2; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
  return out.includes("@") ? out : null;
}

/** Every "email" value inside JSON-LD blocks (schema.org Organization / Person / ContactPoint …). */
export function jsonLdEmails(html: string): string[] {
  const out: string[] = [];
  for (const block of jsonLdBlocks(html)) {
    walkJson(block, (key, value) => {
      if (key.toLowerCase() === "email" && typeof value === "string") out.push(value.replace(/^mailto:/i, ""));
    });
  }
  return out;
}

/** Parsed <script type="application/ld+json"> blocks (invalid JSON is skipped). */
export function jsonLdBlocks(html: string): unknown[] {
  const out: unknown[] = [];
  for (const m of html.matchAll(/<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      out.push(JSON.parse(m[1].trim()));
    } catch {
      /* ignore broken JSON-LD */
    }
  }
  return out;
}

function walkJson(v: unknown, fn: (key: string, value: unknown, parent: Record<string, unknown>) => void, depth = 0) {
  if (depth > 12 || v === null || typeof v !== "object") return;
  if (Array.isArray(v)) {
    for (const x of v) walkJson(x, fn, depth + 1);
    return;
  }
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    fn(k, val, v as Record<string, unknown>);
    walkJson(val, fn, depth + 1);
  }
}

/** Find all candidate emails in an HTML string (text, mailto: links, obfuscation, Cloudflare, JSON-LD, meta tags). */
/**
 * Emails a visitor can see: visible page text (after entities and "name [at] domain [dot] com"),
 * mailto: links, and Cloudflare-protected addresses (shown on the page by Cloudflare).
 * Never read from scripts (JSON-LD included), styles, comments, templates, meta tags, attributes
 * or any other source code — that is where third-party and builder addresses hide.
 */
export function extractEmails(html: string): string[] {
  const found = new Set<string>();
  const add = (raw: string) => {
    const cleaned = raw.trim().toLowerCase().replace(/^mailto:/, "").replace(/^[.,;:]+|[.,;:]+$/g, "");
    if (cleaned) found.add(cleaned);
  };
  const page = withoutCode(html);

  // mailto: links (may be URL-encoded and carry ?subject=)
  for (const m of page.matchAll(/href\s*=\s*["']?\s*mailto:([^"'?>\s]+)/gi)) {
    let v = m[1];
    try {
      v = decodeURIComponent(v);
    } catch {
      /* keep raw */
    }
    for (const part of decodeHtmlEntities(v).split(/[,;]/)) {
      const e = part.match(EMAIL_RE);
      if (e) e.forEach(add);
    }
  }

  // Cloudflare-protected addresses (decoded by Cloudflare's script into visible text)
  for (const m of page.matchAll(/data-cfemail=["']([0-9a-f]+)["']/gi)) {
    const e = decodeCfEmail(m[1]);
    if (e) add(e);
  }
  for (const m of page.matchAll(/email-protection#([0-9a-f]+)/gi)) {
    const e = decodeCfEmail(m[1]);
    if (e) add(e);
  }

  // Visible text only, after entity decoding and de-obfuscation
  const text = deobfuscate(decodeHtmlEntities(page.replace(/<[^>]+>/g, " ")));
  for (const m of text.matchAll(EMAIL_RE)) add(m[0]);

  return [...found].filter((e) => !isJunkEmail(e));
}

/** HTML without scripts, styles, comments, templates, SVG and <head> — only what is rendered. */
function withoutCode(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|template|svg|iframe|object)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<head\b[\s\S]*?<\/head\s*>/gi, " ");
}

const JUNK_DOMAINS = [
  "example.com", "example.org", "example.net", "example.my", "test.com", "domain.com", "email.com",
  "yourdomain.com", "yourcompany.com", "company.com", "website.com", "mysite.com", "sitename.com",
  "sentry.io", "sentry-next.wixpress.com", "sentry.wixpress.com", "wixpress.com", "wix.com",
  "ingest.sentry.io", "godaddy.com", "secureserver.net", "squarespace.com", "wordpress.com",
  "wordpress.org", "w3.org", "schema.org", "cloudflare.com", "mailchimp.com", "sendgrid.net",
  "hubspot.com", "shopify.com", "webflow.io", "elementor.com", "wpengine.com", "hostinger.com",
  "jquery.com", "github.com", "gravatar.com", "googleusercontent.com", "sentry.zendesk.com",
  "u.uptimerobot.com", "localhost", "sample.com", "mail.example", "yoursite.com", "yourwebsite.com",
  "domain.my", "company.my", "email.my", "xyz.com", "abc.com", "placeholder.com", "acme.com",
  "wix-sentry.com", "parastorage.com", "wixstatic.com", "sentry.wixpress.com", "zendesk.com",
  "freshdesk.com", "intercom.io", "intercom-mail.com", "mailgun.org", "amazonses.com", "smtp.com",
];

const JUNK_LOCAL = /^(?:name|your(?:name|email|\.?name|\.?email)?|email|e-?mail|user(?:name)?|someone|john\.?doe|jane\.?doe|test|testing|example|sample|abc|xxx+|placeholder|firstname\.?lastname|first\.?last|noreply|no-reply|donotreply|do-not-reply|bounce|bounces|mailer-daemon|postmaster|wordpress|webmaster|privacy-policy)$/i;

const ASSET_TLD = /\.(?:png|jpe?g|gif|svg|webp|avif|ico|bmp|tiff?|css|js|mjs|json|woff2?|ttf|eot|mp4|webm|mp3|pdf|zip)$/i;

/** True for matches that are not real contact addresses. */
export function isJunkEmail(email: string): boolean {
  const e = email.toLowerCase();
  if (e.length > 254) return true;
  const at = e.lastIndexOf("@");
  if (at < 1) return true;
  const local = e.slice(0, at);
  const domain = e.slice(at + 1);
  if (ASSET_TLD.test(e)) return true; // logo@2x.png etc.
  if (/@\d+x\./.test(e) || /(?:^|[._-])\d+x$/.test(local)) return true;
  if (JUNK_LOCAL.test(local)) return true;
  if (/^[0-9a-f]{16,}$/i.test(local)) return true; // Sentry DSN keys / hashes
  if (/^[0-9a-f-]{24,}$/i.test(local)) return true; // UUID-like ids
  if (/^\d+$/.test(local) && local.length > 8) return true; // long numeric ids
  if (/\.\./.test(e) || local.startsWith(".") || local.endsWith(".")) return true;
  if (/^\d+(?:\.\d+)*$/.test(domain.split(".").slice(0, -1).join("."))) return true; // version strings like 1.2.3@
  if (JUNK_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`))) return true;
  if (/(?:^|\.)(?:example|invalid|test|localhost)$/.test(domain)) return true;
  return false;
}

export const FREE_MAIL_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "yahoo.com.my", "ymail.com", "rocketmail.com",
  "hotmail.com", "hotmail.my", "outlook.com", "outlook.my", "live.com", "live.com.my", "msn.com",
  "icloud.com", "me.com", "aol.com", "proton.me", "protonmail.com", "zoho.com", "gmx.com",
]);

const SECOND_LEVEL = new Set(["com", "net", "org", "edu", "gov", "co", "ac", "mil", "name", "biz"]);

/** Approximate registrable domain: www.foo.com.my → foo.com.my, a.b.foo.com → foo.com */
export function baseDomain(host: string): string {
  const h = host.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  const parts = h.split(".");
  if (parts.length <= 2) return h;
  const tld = parts[parts.length - 1];
  const sld = parts[parts.length - 2];
  if (tld.length === 2 && SECOND_LEVEL.has(sld)) return parts.slice(-3).join(".");
  return parts.slice(-2).join(".");
}

export function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function classifyEmail(email: string, websiteUrl?: string): EmailType {
  const domain = email.slice(email.lastIndexOf("@") + 1).toLowerCase();
  if (FREE_MAIL_DOMAINS.has(domain)) return "free-mail";
  const host = websiteUrl ? hostOf(websiteUrl) : null;
  if (host && baseDomain(host) === baseDomain(domain)) return "same-domain";
  return "other";
}

const EMAIL_TYPE_RANK: Record<EmailType, number> = { "same-domain": 0, "free-mail": 1, other: 2 };

export function sortEmails<T extends { address: string; type: EmailType }>(emails: T[]): T[] {
  const pref = /^(?:hello|hi|info|contact|enquir|inquir|sales|marketing|business|partner|team)/;
  return [...emails].sort((a, b) => {
    const t = EMAIL_TYPE_RANK[a.type] - EMAIL_TYPE_RANK[b.type];
    if (t) return t;
    const pa = pref.test(a.address) ? 0 : 1;
    const pb = pref.test(b.address) ? 0 : 1;
    return pa - pb || a.address.localeCompare(b.address);
  });
}

export interface LinkInfo {
  href: string;
  text: string;
}

/** Extract <a href> links with their text (resolved against base). */
export function extractLinks(html: string, baseUrl: string): LinkInfo[] {
  const out: LinkInfo[] = [];
  for (const m of html.matchAll(/<a\b[^>]*?href\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi)) {
    const raw = decodeHtmlEntities(m[2].trim());
    if (!raw || /^(?:javascript:|#|tel:|data:)/i.test(raw)) continue;
    try {
      const href = new URL(raw, baseUrl).toString();
      const text = decodeHtmlEntities(m[3].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
      out.push({ href, text });
    } catch {
      /* invalid url */
    }
  }
  return out;
}

const CONTACT_HINT = /contact|about|hubungi|team|tentang|kami|get-in-touch|reach/i;

/** Same-site links that likely lead to contact info, best candidates first. */
export function findContactLinks(links: LinkInfo[], siteUrl: string): string[] {
  const host = hostOf(siteUrl);
  if (!host) return [];
  const base = baseDomain(host);
  const scored = new Map<string, number>();
  for (const l of links) {
    const h = hostOf(l.href);
    if (!h || baseDomain(h) !== base) continue;
    if (!/^https?:/i.test(l.href)) continue;
    if (/\.(?:pdf|jpe?g|png|gif|zip|docx?|xlsx?|mp4)(?:$|\?)/i.test(l.href)) continue;
    const path = new URL(l.href).pathname;
    let score = 0;
    if (/contact|hubungi/i.test(path) || /contact|hubungi/i.test(l.text)) score += 3;
    if (/about|tentang/i.test(path) || /about|tentang/i.test(l.text)) score += 2;
    if (/team|kami/i.test(path) || /team/i.test(l.text)) score += 1;
    if (!score && !CONTACT_HINT.test(path) && !CONTACT_HINT.test(l.text)) continue;
    const clean = l.href.split("#")[0];
    scored.set(clean, Math.max(scored.get(clean) ?? 0, score || 1));
  }
  return [...scored.entries()].sort((a, b) => b[1] - a[1]).map(([u]) => u);
}

/** Pick the first plausible company profile link for each network. */
export function extractSocials(links: LinkInfo[]): Socials {
  const s: Socials = {};
  for (const { href } of links) {
    let u: URL;
    try {
      u = new URL(href);
    } catch {
      continue;
    }
    const host = u.hostname.replace(/^(?:www|m|web|[a-z]{2})\./, "");
    const path = u.pathname.replace(/\/+$/, "");
    if (!path || path === "/") continue;
    if (!s.linkedin && host === "linkedin.com" && /^\/(?:company|in|school)\/[^/]+/.test(path)) {
      s.linkedin = `https://www.linkedin.com${path}`;
    } else if (
      !s.facebook &&
      (host === "facebook.com" || host === "fb.com") &&
      !/^\/(?:sharer|share|dialog|plugins|tr|login|privacy|policies|help|watch)\b/.test(path)
    ) {
      s.facebook = `https://www.facebook.com${path}`;
    } else if (!s.instagram && host === "instagram.com" && !/^\/(?:p|reel|explore|accounts|stories)\b/.test(path)) {
      s.instagram = `https://www.instagram.com${path}`;
    }
  }
  return s;
}


/** Inbox names that belong to a role, not a person. */
const GENERIC_LOCAL = /^(?:info|hello|hi|hey|contact|contactus|enquir(?:y|ies)|inquir(?:y|ies)|admin|administrator|sales|marketing|support|help|helpdesk|service|services|cs|customer(?:care|service)?|office|team|studio|general|business|biz|partners?|partnership|media|press|pr|hr|careers?|jobs|recruit(?:ment|ing)?|hiring|billing|accounts?|finance|invoice|ops|operations|projects?|digital|ads|social|creative|design|seo|growth|talk|letstalk|connect|mail|email|web|website|booking|bookings|reservations?|order|orders|feedback|legal|compliance|privacy|admission|hq|main|reception|newbiz|newbusiness|agency|kerjaya|pertanyaan|hubungi|urusan)\d*$/i;

export function isGenericEmail(email: string): boolean {
  const local = email.slice(0, email.lastIndexOf("@")).toLowerCase();
  return GENERIC_LOCAL.test(local) || /^(?:info|hello|contact|sales|admin|enquiry|support)[._-]/.test(local);
}

/** Generic inbox preference for outreach: hello@/contact@ beat info@/admin@. */
export function genericRank(email: string): number {
  const local = email.slice(0, email.lastIndexOf("@")).toLowerCase();
  const order = ["hello", "hi", "contact", "enquiry", "enquiries", "inquiry", "talk", "letstalk", "newbiz", "business", "partners", "partnership", "marketing", "sales", "team", "studio", "info", "general", "office", "admin", "support"];
  const i = order.indexOf(local);
  return i === -1 ? order.length : i;
}

/** Plain-ish text of a page with block boundaries kept as newlines. */
export function htmlToLines(html: string): string[] {
  const text = decodeHtmlEntities(
    html
      .replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/?(?:p|div|li|ul|ol|h[1-6]|section|article|header|footer|figure|figcaption|td|tr|th|table|span|a|strong|b|em|small|dt|dd|label|button)\b[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  );
  return text
    .split(/\n+/)
    .map((l) => l.replace(/[\s\u00a0]+/g, " ").trim())
    .filter(Boolean);
}

export interface SiteSignals {
  agencyKeywords: boolean;
  hiring: boolean;
  contactForm: boolean;
}

const AGENCY_WORDS = /\b(?:digital marketing|performance marketing|social media|seo|search engine optimi[sz]ation|sem|ppc|google ads|facebook ads|meta ads|tiktok ads|paid (?:media|ads|social)|ads? management|advertising|branding|content marketing|influencer|marketing agency|pemasaran digital|pengiklanan)\b/i;
const HIRING_WORDS = /\b(?:careers?|we(?:'|’)?re hiring|join (?:our|the) team|vacanc(?:y|ies)|job openings?|open positions?|kerjaya|jawatan kosong)\b/i;
const FORM_HINT = /wpcf7|wpforms|gform_wrapper|elementor-form|hs-form|hbspt\.forms|jotform|typeform|formspree|ninja-forms|fluentform|forminator|contact-form/i;

/** Signals used by the lead score: agency services mentioned, hiring/careers, contact form present. */
export function detectSignals(html: string, links: LinkInfo[]): SiteSignals {
  const text = htmlToLines(html).join(" ");
  const hasForm = /<form\b[\s\S]*?<\/form>/i.test(html) && /<(?:textarea|input[^>]+type=["']?email)/i.test(html);
  return {
    agencyKeywords: AGENCY_WORDS.test(text),
    hiring: HIRING_WORDS.test(text) || links.some((l) => /\/(?:careers?|jobs|hiring|join-us|kerjaya)\b/i.test(l.href) || /^(?:careers?|jobs|we'?re hiring|join us)$/i.test(l.text)),
    contactForm: hasForm || FORM_HINT.test(html),
  };
}
