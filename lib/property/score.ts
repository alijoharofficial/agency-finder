// Property Agent Finder: pure rules (scoring, brokerage match, website keys, dedupe). Unit tested.
import { baseDomain, FREE_MAIL_DOMAINS, hostOf } from "@/lib/crawler/extract";
import type { AgentEmail, PropertyAgent, ScoreLine } from "./types";

/** Realtor titles that make a named person on the website count as an agent. */
export const AGENT_TITLE_RE =
  /\b(?:realtor(?:®|\(r\))?|real estate (?:agent|advisor|professional|consultant|specialist|broker|salesperson)|associate broker|designated broker|broker(?:[- ]owner|\/owner)?|team lead(?:er)?|listing (?:agent|specialist)|buyer'?s? (?:agent|specialist)|sales (?:agent|associate)|agent|owner|founder|principal)\b/i;

/** IDX / home-search widgets and phrases on an agent site. */
export const HOME_SEARCH_RE =
  /\b(?:home search|property search|search (?:all )?(?:homes|properties|listings|the mls)|find (?:your|a) (?:dream )?home|mls search|idx|ihomefinder|showcase ?idx|idxbroker|buying ?buddy|kvcore|boomtown|sierra interactive|real ?geeks|lofty|chime\.me|flexmls|homes for sale in)\b/i;

/** Shared hosts where one domain holds many agents (brokerage profile pages, portals, link pages). */
const SHARED_DOMAINS = [
  "kw.com",
  "kwrealty.com",
  "remax.com",
  "coldwellbanker.com",
  "coldwellbankerhomes.com",
  "century21.com",
  "exprealty.com",
  "compass.com",
  "bhhs.com",
  "bhhsaz.com",
  "homesmart.com",
  "realtyonegroup.com",
  "redfin.com",
  "zillow.com",
  "realtor.com",
  "trulia.com",
  "homes.com",
  "russlyon.com",
  "westusa.com",
  "myhomegroup.com",
  "realtyexecutives.com",
  "longrealty.com",
  "sothebysrealty.com",
  "howardhanna.com",
  "weichert.com",
  "bhgre.com",
  "evrealestate.com",
  "unitedrealestate.com",
  "joinreal.com",
  "facebook.com",
  "instagram.com",
  "linkedin.com",
  "linktr.ee",
  "yelp.com",
  "google.com",
  "business.site",
  "wixsite.com",
  "godaddysites.com",
];

export function isSharedDomain(domain: string): boolean {
  return SHARED_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`));
}

/** Dedupe key for a website: the registrable domain, or domain + first path part on shared sites. */
export function siteKeyOf(website: string | undefined): { key?: string; shared: boolean; domain?: string } {
  if (!website) return { shared: false };
  let u: URL;
  try {
    u = new URL(website.includes("://") ? website : `https://${website}`);
  } catch {
    return { shared: false };
  }
  const host = hostOf(u.toString());
  if (!host) return { shared: false };
  const domain = baseDomain(host);
  if (!isSharedDomain(domain)) return { key: domain, shared: false, domain };
  const sub = host.replace(/^www\./, "");
  const part = u.pathname.split("/").filter(Boolean)[0]?.toLowerCase();
  // Agent subdomains (jane.kw.com) are unique on their own; otherwise use the first path part.
  const key = sub !== domain ? sub : part ? `${domain}/${part}` : undefined;
  return { key, shared: true, domain };
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9/]+/g, " ")
    .trim();

/** Brokerage named in the business name (whole-word match). */
export function matchBrokerage(name: string, brokerages: string[]): string | undefined {
  const n = ` ${norm(name)} `;
  return brokerages.find((b) => {
    const bb = norm(b);
    return bb && n.includes(` ${bb} `);
  });
}

const OFFICE_HINT_RE = /\b(?:realty|real estate|properties|office|brokerage|group|homes|associates|inc|llc)\b/i;
const PERSON_HINT_RE = /\s[-–|@]\s|\bwith\b|\bat\b|\bteam\b|\bpllc\b|,?\s*realtor\b|\bagent\b/i;

/**
 * A large brokerage office (e.g. "Keller Williams Realty Phoenix") rather than an agent working there
 * ("Jane Smith - Keller Williams", "The Smith Team | eXp Realty"). Offices are marked "Review".
 */
export function brokerageOffice(name: string, brokerage: string | undefined): boolean {
  if (!brokerage) return false;
  if (PERSON_HINT_RE.test(name)) return false;
  const rest = norm(name).replace(norm(brokerage), " ").replace(/\s+/g, " ").trim();
  // Only the brand plus office words / a place name left → an office.
  const words = rest.split(" ").filter(Boolean);
  return words.length <= 4 && (words.length === 0 || OFFICE_HINT_RE.test(rest) || words.length <= 2);
}

export function emailDomain(e: string): string {
  return e.split("@")[1]?.toLowerCase() ?? "";
}

/** A business email: any address that is not free-mail (gmail, yahoo, outlook…). */
export function isBusinessEmail(email: string): boolean {
  const d = emailDomain(email);
  return Boolean(d) && !FREE_MAIL_DOMAINS.has(d);
}

/** Best email to contact: a personal business address first, then any business address, then free-mail. */
export function bestEmail(emails: AgentEmail[]): AgentEmail | undefined {
  const rank = (e: AgentEmail) => {
    const local = e.address.split("@")[0];
    const business = isBusinessEmail(e.address);
    const generic = /^(?:info|hello|contact|office|admin|support|team|sales|homes|listings|inquir|enquir)/.test(local);
    const noreply = /no-?reply|donotreply/.test(local);
    if (noreply) return 9;
    return (business ? 0 : 3) + (generic ? 1 : 0) + (e.source === "Website" ? 0 : 0.5);
  };
  return [...emails].sort((a, b) => rank(a) - rank(b))[0];
}

/**
 * Score out of 100 with a reason per line:
 * +30 business email · +25 solo agent or small team · +20 home search or lead form · +15 working website · +10 office phone.
 */
export function scoreAgent(a: Pick<PropertyAgent, "emails" | "site" | "phone" | "website" | "review" | "reviewReason" | "brokerage">): { score: number; lines: ScoreLine[] } {
  const lines: ScoreLine[] = [];
  const biz = a.emails.find((e) => isBusinessEmail(e.address));
  const free = a.emails.find((e) => !isBusinessEmail(e.address));
  lines.push({
    points: biz ? 30 : 0,
    max: 30,
    label: "Business email",
    reason: biz ? `${biz.address} (${biz.source})` : free ? `Only a free-mail address (${free.address}) — not counted` : "No email published",
  });

  const small = !a.review && (a.site.agentsListed === 0 || a.site.agentsListed <= 8);
  lines.push({
    points: small ? 25 : 0,
    max: 25,
    label: "Solo agent or small team",
    reason: a.review
      ? (a.reviewReason ?? "Large brokerage office")
      : a.site.agentsListed > 8
        ? `${a.site.agentsListed} agents listed on the website`
        : a.site.agentsListed > 0
          ? `${a.site.agentsListed} agent${a.site.agentsListed === 1 ? "" : "s"} listed${a.brokerage ? `, works with ${a.brokerage}` : ""}`
          : `Not a brokerage office${a.brokerage ? ` (agent with ${a.brokerage})` : ""}`,
  });

  const hs = a.site.homeSearch || a.site.leadForm;
  lines.push({
    points: hs ? 20 : 0,
    max: 20,
    label: "Home search or lead form",
    reason: a.site.homeSearch && a.site.leadForm ? "Home search and lead form" : a.site.homeSearch ? "Home search / IDX on the site" : a.site.leadForm ? "Lead / contact form" : a.site.scanned ? "Neither found" : "Website not checked",
  });

  lines.push({
    points: a.site.working ? 15 : 0,
    max: 15,
    label: "Working website",
    reason: !a.website ? "No website on Google" : a.site.working ? `Loaded (${a.site.pages} page${a.site.pages === 1 ? "" : "s"} checked)` : a.site.working === false ? (a.site.note ?? "Did not load") : "Not checked yet",
  });

  lines.push({ points: a.phone ? 10 : 0, max: 10, label: "Office phone", reason: a.phone ? a.phone : "No phone on Google" });
  return { score: lines.reduce((n, l) => n + l.points, 0), lines };
}

/** City from a US formatted address "123 Main St, Mesa, AZ 85201, USA", else the searched city. */
export function cityFromAddress(address: string | undefined, fallback: string): string {
  const m = address?.match(/,\s*([^,]+),\s*[A-Z]{2}\s+\d{5}/);
  return m?.[1]?.trim() || fallback;
}

/** Brokerage from an email or website domain (kw.com → Keller Williams). */
const BROKERAGE_BY_DOMAIN: Record<string, string> = {
  "kw.com": "Keller Williams",
  "kwrealty.com": "Keller Williams",
  "remax.com": "RE/MAX",
  "remax.net": "RE/MAX",
  "coldwellbanker.com": "Coldwell Banker",
  "cbrealty.com": "Coldwell Banker",
  "century21.com": "Century 21",
  "c21.com": "Century 21",
  "exprealty.com": "eXp Realty",
  "exprealty.net": "eXp Realty",
  "compass.com": "Compass",
  "bhhs.com": "Berkshire Hathaway",
  "bhhsaz.com": "Berkshire Hathaway",
  "homesmart.com": "HomeSmart",
  "realtyonegroup.com": "Realty ONE Group",
  "russlyon.com": "Russ Lyon Sotheby's",
  "westusa.com": "West USA Realty",
  "myhomegroup.com": "My Home Group",
  "realtyexecutives.com": "Realty Executives",
  "longrealty.com": "Long Realty",
};

export function brokerageFromDomain(domain: string | undefined): string | undefined {
  return domain ? BROKERAGE_BY_DOMAIN[baseDomain(domain)] : undefined;
}

/**
 * Score out of 100 for a saved agent (every saved agent has a checked email and a working website):
 * +30 business email · +25 solo agent or small team · +20 home search or lead form · +15 working website · +10 office phone.
 */
export function scoreSaved(a: {
  email: string;
  emailType: string;
  review: boolean;
  reviewReason?: string;
  brokerage?: string;
  agentsListed: number;
  homeSearch: boolean;
  leadForm: boolean;
  pages: number;
  phone?: string;
}): { score: number; lines: ScoreLine[] } {
  const biz = isBusinessEmail(a.email);
  const small = !a.review && a.agentsListed <= 8;
  const lines: ScoreLine[] = [
    { points: biz ? 30 : 0, max: 30, label: "Business email", reason: biz ? `${a.email} (${a.emailType})` : `Free-mail address (${a.email}) — not counted` },
    {
      points: small ? 25 : 0,
      max: 25,
      label: "Solo agent or small team",
      reason: a.review
        ? (a.reviewReason ?? "Large brokerage office")
        : a.agentsListed > 8
          ? `${a.agentsListed} agents listed on the website`
          : a.agentsListed > 0
            ? `${a.agentsListed} agent${a.agentsListed === 1 ? "" : "s"} listed${a.brokerage ? `, works with ${a.brokerage}` : ""}`
            : `Not a brokerage office${a.brokerage ? ` (agent with ${a.brokerage})` : ""}`,
    },
    {
      points: a.homeSearch || a.leadForm ? 20 : 0,
      max: 20,
      label: "Home search or lead form",
      reason: a.homeSearch && a.leadForm ? "Home search and lead form" : a.homeSearch ? "Home search / IDX on the site" : a.leadForm ? "Lead / contact form" : "Neither found",
    },
    { points: 15, max: 15, label: "Working website", reason: `Loaded (${a.pages} page${a.pages === 1 ? "" : "s"} checked)` },
    { points: a.phone ? 10 : 0, max: 10, label: "Office phone", reason: a.phone ? `${a.phone} (on the website)` : "No phone on the website" },
  ];
  return { score: lines.reduce((n, l) => n + l.points, 0), lines };
}
