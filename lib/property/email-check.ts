// Property Agent Finder: which published email to accept, and its type. Pure rules (no network)
// except `chooseEmail`, which takes the MX lookup as an argument. Unit tested.
//
// Accepted only when: the format is valid, it was published on the agent's site, it is not a
// junk / role address we never contact, it belongs to the agent (site domain, free-mail, a
// brokerage or a real-estate domain — not the web designer, IDX vendor or tracker), and its domain
// has working MX records. Never guessed or created. "Format and domain checked" — not "verified".
import { baseDomain, FREE_MAIL_DOMAINS, isJunkEmail } from "@/lib/crawler/extract";
import type { EmailType } from "./types";

const EMAIL_FORMAT_RE = /^[a-z0-9](?:[a-z0-9._%+-]{0,62}[a-z0-9])?@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

/** Role addresses we never contact (in addition to the shared junk rules). */
const NEVER_LOCAL_RE =
  /^(?:no-?reply|do-?not-?reply|donotreply|privacy|abuse|webmaster|postmaster|hostmaster|mailer-daemon|bounce[s]?|unsubscribe|dmca|legal|compliance|security|spam|root|wordpress|wpadmin|support|helpdesk|billing|test|example|sample|user|username|email|name|your\.?name|yourname|you)$/i;

/** Website builders, IDX / CRM vendors, trackers and hosting — their addresses are never the agent's. */
const VENDOR_DOMAINS = [
  "wix.com", "wixpress.com", "squarespace.com", "weebly.com", "godaddy.com", "secureserver.net", "wordpress.com",
  "wpengine.com", "webflow.io", "duda.co", "site123.com", "jimdo.com", "strikingly.com", "hostgator.com", "bluehost.com",
  "kvcore.com", "insiderealestate.com", "boomtownroi.com", "realgeeks.com", "sierrainteractive.com", "placester.com",
  "agentfire.com", "luxurypresence.com", "lofty.com", "chime.me", "ihomefinder.com", "idxbroker.com", "showcaseidx.com",
  "buyingbuddy.com", "flexmls.com", "fbsdata.com", "realtyna.com", "homesnap.com", "zillow.com", "trulia.com",
  "realtor.com", "move.com", "homes.com", "redfin.com", "google.com", "googlemail.com", "facebook.com", "sentry.io",
  "hotjar.com", "hubspot.com", "mailchimp.com", "constantcontact.com", "sendgrid.net", "mailgun.org", "zendesk.com",
  "cloudflare.com", "example.com", "example.org", "test.com", "domain.com", "yourdomain.com",
];

/** Brokerage email domains (the agent's brokerage mailbox is still theirs). */
export const BROKERAGE_EMAIL_DOMAINS = [
  "kw.com", "kwrealty.com", "remax.net", "remax.com", "cbrealty.com", "coldwellbanker.com", "cbhomes.com", "century21.com",
  "c21.com", "exprealty.com", "exprealty.net", "compass.com", "bhhsaz.com", "bhhs.com", "homesmart.com", "realtyonegroup.com",
  "russlyon.com", "westusa.com", "myhomegroup.com", "realtyexecutives.com", "longrealty.com", "sothebysrealty.com",
  "howardhanna.com", "weichert.com", "bhgre.com", "evrealestate.com", "unitedrealestate.com", "joinreal.com", "onereal.com",
];

/** Domains that are clearly a real-estate business of their own (vanity domain of the agent / team). */
const REAL_ESTATE_DOMAIN_RE = /realt|estate|homes?|house|propert|broker|sells|living|group|team|agent|^az|az$|arizona|phoenix|mesa|gilbert|chandler|scottsdale|glendale|peoria/i;

const OFFICE_LOCAL_RE = /^(?:info|contact|contactus|office|hello|hi|inquir(?:y|ies)|enquir(?:y|ies)|sales|mail|frontdesk|reception|general|admin|listings|leads|homes|realty|main)\d*$/i;
const TEAM_LOCAL_RE = /team|group|crew|partners|associates/i;

export interface EmailContext {
  /** Registrable domain of the agent's website. */
  siteDomain: string;
  agentName?: string;
  siteName?: string;
}

export function validFormat(address: string): boolean {
  return address.length <= 254 && EMAIL_FORMAT_RE.test(address.toLowerCase());
}

const domainOf = (e: string) => e.slice(e.lastIndexOf("@") + 1).toLowerCase();
const inList = (d: string, list: string[]) => list.some((x) => d === x || d.endsWith(`.${x}`));

/** Why an address is rejected before the MX check, or undefined when it may be used. */
export function rejectReason(address: string, ctx: EmailContext): string | undefined {
  const e = address.trim().toLowerCase();
  if (!validFormat(e)) return "invalid format";
  if (isJunkEmail(e)) return "placeholder, file name or tracker address";
  const local = e.slice(0, e.lastIndexOf("@"));
  const domain = domainOf(e);
  if (NEVER_LOCAL_RE.test(local)) return `${local}@ is a role address we never contact`;
  if (inList(domain, VENDOR_DOMAINS)) return `${domain} belongs to a website builder, IDX vendor or tracker`;
  const base = baseDomain(domain);
  if (ctx.siteDomain && base === baseDomain(ctx.siteDomain)) return undefined;
  if (FREE_MAIL_DOMAINS.has(domain)) return undefined;
  if (inList(domain, BROKERAGE_EMAIL_DOMAINS)) return undefined;
  if (REAL_ESTATE_DOMAIN_RE.test(base.split(".")[0])) return undefined;
  return `${domain} looks like another company (not the agent's or brokerage's domain)`;
}

const words = (s?: string) =>
  (s ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z ]+/g, " ")
    .split(" ")
    .filter((w) => w.length >= 3 && !["the", "team", "group", "realty", "real", "estate", "realtor", "homes", "and", "with"].includes(w));

/** Personal (a person's mailbox), Team or Office (info@, contact@…). */
export function emailType(address: string, ctx: Pick<EmailContext, "agentName" | "siteName">): EmailType {
  const local = address.toLowerCase().split("@")[0];
  if (OFFICE_LOCAL_RE.test(local)) return "Office";
  if (TEAM_LOCAL_RE.test(local)) return "Team";
  const name = words(ctx.agentName);
  if (name.some((w) => local.includes(w))) return "Personal";
  const site = words(ctx.siteName);
  if (/team|group/i.test(ctx.siteName ?? "") && site.some((w) => local.includes(w))) return "Team";
  return "Personal";
}

const TYPE_RANK: Record<EmailType, number> = { Personal: 0, Team: 1, Office: 2 };

export interface FoundEmail {
  address: string;
  /** Page it was published on. */
  page: string;
}

export interface ChosenEmail extends FoundEmail {
  type: EmailType;
}

export interface EmailChoice {
  chosen?: ChosenEmail;
  /** Every address looked at and why it was not used. */
  rejected: { address: string; reason: string }[];
}

/** Candidates that passed the rules, best first (Personal → Team → Office, site domain before others). */
export function rankEmails(found: FoundEmail[], ctx: EmailContext): { ok: ChosenEmail[]; rejected: EmailChoice["rejected"] } {
  const seen = new Set<string>();
  const ok: ChosenEmail[] = [];
  const rejected: EmailChoice["rejected"] = [];
  for (const f of found) {
    const address = f.address.trim().toLowerCase();
    if (seen.has(address)) continue;
    seen.add(address);
    const why = rejectReason(address, ctx);
    if (why) rejected.push({ address, reason: why });
    else ok.push({ address, page: f.page, type: emailType(address, ctx) });
  }
  const own = (e: ChosenEmail) => (ctx.siteDomain && baseDomain(domainOf(e.address)) === baseDomain(ctx.siteDomain) ? 0 : 1);
  ok.sort((a, b) => TYPE_RANK[a.type] - TYPE_RANK[b.type] || own(a) - own(b));
  return { ok, rejected };
}

/** MX lookup: true = has mail servers, false = none / no such domain, null = lookup failed. */
export type MxLookup = (domain: string) => Promise<boolean | null>;

/** The best published email whose domain has MX records, or none. */
export async function chooseEmail(found: FoundEmail[], ctx: EmailContext, mx: MxLookup): Promise<EmailChoice> {
  const { ok, rejected } = rankEmails(found, ctx);
  const cache = new Map<string, boolean | null>();
  for (const e of ok) {
    const d = domainOf(e.address);
    if (!cache.has(d)) cache.set(d, await mx(d));
    const has = cache.get(d);
    if (has === true) return { chosen: e, rejected };
    rejected.push({ address: e.address, reason: has === false ? `${d} has no mail server (MX)` : `could not check ${d} (DNS lookup failed)` });
  }
  return { rejected };
}
