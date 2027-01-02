// One set of email rules for all three tools (Agency Finder, Job Finder, Property Agent Finder).
// Pure (no network) except `keepValidEmails`, which takes the MX lookup as an argument. Unit tested.
//
// An email is accepted only when:
//   1. its format is valid;
//   2. it is not a role / placeholder / tracker address (bugreport, support, seo, webmaster, noreply,
//      privacy, abuse, example, test …, image file names, hashes);
//   3. its domain is the company's own website domain (same name with another country ending
//      counts, e.g. brightpixel.com ↔ brightpixel.com.my), one of the extra domains the tool allows
//      (a brokerage), or a personal mailbox (gmail, yahoo, outlook, hotmail, icloud, aol);
//   4. the domain has working MX records.
// A website builder's or design company's address is therefore rejected — unless it is that
// company's own address on its own website (a web or marketing agency). Nothing is ever guessed.
// Where the email was read (visible text, mailto links, Cloudflare-protected text) is decided by
// the scanner (lib/crawler/extract.ts), which no longer reads scripts, comments or raw HTML.
import { baseDomain, isJunkEmail } from "@/lib/crawler/extract";

const EMAIL_FORMAT_RE = /^[a-z0-9](?:[a-z0-9._%+-]{0,62}[a-z0-9])?@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

/** Local parts we never contact, on any domain (also with digits or separators, e.g. bug-report2@). */
const NEVER_LOCAL_RE =
  /^(?:bugs?|bug-?reports?|bugreports?|support|tech-?support|customer-?support|helpdesk|help|seo|webmaster|web-?admin|hostmaster|postmaster|mailer-?daemon|no-?reply|noreplies|do-?not-?reply|donotreply|privacy|privacy-?policy|data-?protection|gdpr|dpo|abuse|spam|security|example|examples|sample|test|testing|tester|demo|bounces?|unsubscribe|dmca|root|wordpress|wpadmin|devnull|null|nobody)[._-]?\d*$/i;

/** Website builders, hosting, IDX / CRM vendors, trackers and listing portals. */
export const VENDOR_DOMAINS = [
  "wix.com", "wixpress.com", "squarespace.com", "weebly.com", "godaddy.com", "secureserver.net", "wordpress.com",
  "wordpress.org", "wpengine.com", "webflow.io", "webflow.com", "duda.co", "site123.com", "jimdo.com", "strikingly.com",
  "hostgator.com", "bluehost.com", "hostinger.com", "shopify.com", "elementor.com", "framer.com", "carrd.co",
  "kvcore.com", "insiderealestate.com", "boomtownroi.com", "realgeeks.com", "sierrainteractive.com", "placester.com",
  "agentfire.com", "luxurypresence.com", "lofty.com", "chime.me", "ihomefinder.com", "idxbroker.com", "showcaseidx.com",
  "buyingbuddy.com", "flexmls.com", "fbsdata.com", "realtyna.com", "homesnap.com", "zillow.com", "trulia.com",
  "realtor.com", "move.com", "homes.com", "redfin.com", "google.com", "facebook.com", "sentry.io", "hotjar.com",
  "hubspot.com", "mailchimp.com", "constantcontact.com", "sendgrid.net", "mailgun.org", "zendesk.com", "cloudflare.com",
  "iproperty.com.my", "propertyguru.com.my", "mudah.my", "jobstreet.com", "linkedin.com", "indeed.com",
];

/** Personal mailboxes (the person's own inbox). Any country ending: yahoo.com.my, hotmail.my … */
const PERSONAL_MAILBOX_RE = /^(?:gmail|googlemail|yahoo|ymail|outlook|hotmail|icloud|me|mac|aol)\.(?:com?|[a-z]{2})(?:\.[a-z]{2})?$/;

export type EmailSource = "text" | "mailto" | "cloudflare";

export interface EmailRuleContext {
  /** The company's (or agent's) own website — a URL or a host. */
  website?: string;
  /** Other domains that belong to this record, e.g. brokerage mailbox domains. */
  extraDomains?: readonly string[];
}

export interface RejectedEmail {
  address: string;
  reason: string;
}

export const validFormat = (address: string) => address.length <= 254 && EMAIL_FORMAT_RE.test(address.toLowerCase());
export const domainOf = (e: string) => e.slice(e.lastIndexOf("@") + 1).toLowerCase();
const inList = (d: string, list: readonly string[]) => list.some((x) => d === x || d.endsWith(`.${x}`));

export function isPersonalMailbox(address: string): boolean {
  return PERSONAL_MAILBOX_RE.test(domainOf(address));
}

function siteHost(website?: string): string {
  if (!website) return "";
  try {
    return new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/** "brightpixel" from brightpixel.com.my — the name part of a registrable domain. */
const nameOf = (domain: string) => baseDomain(domain).split(".")[0];

/** True when the email's domain is the website's own (same name with another country ending counts). */
export function isOwnDomain(address: string, website?: string): boolean {
  const host = siteHost(website);
  if (!host) return false;
  const a = baseDomain(domainOf(address));
  const b = baseDomain(host);
  if (a === b) return true;
  const n = nameOf(b);
  return n.length >= 4 && nameOf(a) === n;
}

/** Why an address is rejected before the MX check, or undefined when it may be used. */
export function emailRejectReason(address: string, ctx: EmailRuleContext): string | undefined {
  const e = address.trim().toLowerCase();
  if (!validFormat(e)) return "invalid format";
  const local = e.slice(0, e.lastIndexOf("@"));
  const domain = domainOf(e);
  if (NEVER_LOCAL_RE.test(local)) return `${local}@ is an address we never contact`;
  const own = isOwnDomain(e, ctx.website);
  // The shared junk rules (placeholders, file names, hashes, builder/tracker domains). A web or
  // marketing agency's own address on its own website is allowed even if its domain is listed.
  const junk = own ? isJunkEmail(`${local}@neutral-domain.com`) : isJunkEmail(e);
  if (junk) return "placeholder, file name or tracker address";
  if (own) return undefined;
  if (inList(domain, VENDOR_DOMAINS)) return `${domain} belongs to a website builder, vendor or portal, not this company`;
  if (ctx.extraDomains?.length && inList(domain, ctx.extraDomains)) return undefined;
  if (isPersonalMailbox(e)) return undefined;
  return `${domain} does not match the website${ctx.extraDomains?.length ? " or brokerage" : ""} and is not a personal mailbox`;
}

/** MX lookup: true = has mail servers, false = none / no such domain, null = lookup failed. */
export type MxLookup = (domain: string) => Promise<boolean | null>;

export interface EmailCheck {
  /** Addresses that passed every rule, in the order given. */
  valid: string[];
  /** Every address not used and why. */
  rejected: RejectedEmail[];
}

/**
 * Apply every rule, then MX, to each address (lower-cased, deduplicated). A rejected address never
 * stops the search: the next one is checked. MX results are cached per domain in `cache`.
 */
export async function keepValidEmails(addresses: string[], ctx: EmailRuleContext, mx: MxLookup, cache = new Map<string, boolean | null>()): Promise<EmailCheck> {
  const valid: string[] = [];
  const rejected: RejectedEmail[] = [];
  const seen = new Set<string>();
  for (const raw of addresses) {
    const address = raw.trim().toLowerCase();
    if (!address || seen.has(address)) continue;
    seen.add(address);
    const why = emailRejectReason(address, ctx);
    if (why) {
      rejected.push({ address, reason: why });
      continue;
    }
    const d = domainOf(address);
    if (!cache.has(d)) cache.set(d, await mx(d));
    const has = cache.get(d);
    if (has === true) valid.push(address);
    else rejected.push({ address, reason: has === false ? `${d} has no mail server (MX)` : `could not check ${d} (DNS lookup failed)` });
  }
  return { valid, rejected };
}
