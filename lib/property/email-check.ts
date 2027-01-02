// Property Agent Finder: which published email to accept, and its type. The accept / reject
// rules are the shared ones (lib/shared/email-rules.ts) with brokerage domains allowed; this file
// adds the Personal / Team / Office type and the preference order. Never guessed or created.
// "Format and domain checked" — not "verified".
import { baseDomain } from "@/lib/crawler/extract";
import { emailRejectReason, validFormat as sharedValidFormat } from "@/lib/shared/email-rules";
import type { EmailType } from "./types";

/** Brokerage email domains (the agent's brokerage mailbox is still theirs). */
export const BROKERAGE_EMAIL_DOMAINS = [
  "kw.com", "kwrealty.com", "remax.net", "remax.com", "cbrealty.com", "coldwellbanker.com", "cbhomes.com", "century21.com",
  "c21.com", "exprealty.com", "exprealty.net", "compass.com", "bhhsaz.com", "bhhs.com", "homesmart.com", "realtyonegroup.com",
  "russlyon.com", "westusa.com", "myhomegroup.com", "realtyexecutives.com", "longrealty.com", "sothebysrealty.com",
  "howardhanna.com", "weichert.com", "bhgre.com", "evrealestate.com", "unitedrealestate.com", "joinreal.com", "onereal.com",
];

const OFFICE_LOCAL_RE = /^(?:info|contact|contactus|office|hello|hi|inquir(?:y|ies)|enquir(?:y|ies)|sales|mail|frontdesk|reception|general|admin|listings|leads|homes|realty|main)\d*$/i;
const TEAM_LOCAL_RE = /team|group|crew|partners|associates/i;

export interface EmailContext {
  /** Registrable domain of the agent's website. */
  siteDomain: string;
  agentName?: string;
  siteName?: string;
}

export const validFormat = sharedValidFormat;

const domainOf = (e: string) => e.slice(e.lastIndexOf("@") + 1).toLowerCase();

/** Why an address is rejected before the MX check, or undefined when it may be used (shared rules + brokerages). */
export function rejectReason(address: string, ctx: EmailContext): string | undefined {
  return emailRejectReason(address, { website: ctx.siteDomain, extraDomains: BROKERAGE_EMAIL_DOMAINS });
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
