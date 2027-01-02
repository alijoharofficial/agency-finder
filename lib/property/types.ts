// Property Agent Finder: shared types (client-safe, no server imports).

export const PROPERTY_STATUSES = ["New", "Reviewed", "Ready", "Contacted", "Replied", "Demo booked", "Client", "Not interested"] as const;
export type PropertyStatus = (typeof PROPERTY_STATUSES)[number];

export const RESULT_LIMITS = [5, 25, 50] as const;
export type ResultLimit = (typeof RESULT_LIMITS)[number];

export const AZ_LICENCE_LOOKUP = "https://services.azre.gov/publicdatabase/";
export const PROPERTY_TIMEZONE = "America/Phoenix";

export type EmailSource = "Website" | "Hunter" | "Snov.io";

export interface AgentEmail {
  address: string;
  source: EmailSource;
  /** Page the email was published on (website) or the provider's own status. */
  detail?: string;
  at: number;
}

export interface ScoreLine {
  points: number;
  max: number;
  label: string;
  /** Why the points were (or were not) given. */
  reason: string;
}

/** What Google Places and the agent's own website said. Google fields expire with the run (30 days). */
export interface PropertyAgent {
  placeId: string;
  /** Business name on Google (often "Jane Smith - Realtor" or "Smith Team | eXp Realty"). */
  name: string;
  /** Agent name published on the website — blank when none was found (never guessed). */
  agentName?: string;
  /** Large brokerage matched in the name or website, e.g. "Keller Williams". */
  brokerage?: string;
  city: string;
  state: string;
  address?: string;
  phone?: string;
  website?: string;
  /** Dedupe key for the website: the domain, or domain + first path part on shared brokerage / portal sites. */
  siteKey?: string;
  /** True when the website is a shared brokerage / portal page (kw.com/…), not the agent's own domain. */
  sharedSite?: boolean;
  mapsUrl?: string;
  term: string;
  emails: AgentEmail[];
  /** Website check. */
  site: {
    scanned: boolean;
    working: boolean | null;
    homeSearch: boolean;
    leadForm: boolean;
    /** Named agents with a realtor title found on the site. */
    agentsListed: number;
    pages: number;
    note?: string;
  };
  /** Large brokerage office rather than a solo agent / small team → mark "Review". */
  review: boolean;
  reviewReason?: string;
  score: number;
  scoreLines: ScoreLine[];
  /** Hunter / Snov.io were tried (only on "Find email"). */
  providerTried?: { hunter?: string; snov?: string };
  foundAt: number;
  runId: string;
  demo?: boolean;
}

/** Your own fields, kept permanently (not Google content). */
export interface AgentUserFields {
  status: PropertyStatus;
  licenceChecked: boolean;
  listingSeen: boolean;
  notes: string;
  updatedAt: number;
}

export const DEFAULT_USER_FIELDS: AgentUserFields = { status: "New", licenceChecked: false, listingSeen: false, notes: "", updatedAt: 0 };

export type PropertyAgentRow = PropertyAgent & AgentUserFields & { email?: string; emailSource?: EmailSource; doNotContact: boolean };

export interface PropertyQuery {
  city: string;
  term: string;
}

export interface PropertyRunError {
  query: string;
  kind: string;
  message: string;
  fix?: string;
  at: number;
}

export interface PropertyRun {
  id: string;
  createdAt: number;
  updatedAt: number;
  demo: boolean;
  status: "running" | "done" | "stopped" | "error";
  stage: "search" | "scan" | "done";
  params: { cities: string[]; terms: string[]; limit: ResultLimit; state: string };
  queries: PropertyQuery[];
  cursor: number;
  /** Results asked per Google request (Google bills per request, not per result). */
  pageSize: number;
  requestsPlanned: number;
  requestsUsed: number;
  /** Google returned results but none were new (duplicates) or none at all, per query. */
  emptyQueries: number;
  duplicates: number;
  agents: PropertyAgent[];
  scanCursor: number;
  errors: PropertyRunError[];
  stopReason?: string;
  log: { at: number; level: "info" | "warn" | "error"; message: string }[];
}

export interface PropertyRunSummary {
  id: string;
  createdAt: number;
  updatedAt: number;
  demo: boolean;
  status: PropertyRun["status"];
  stage: PropertyRun["stage"];
  cities: string[];
  limit: ResultLimit;
  requestsUsed: number;
  agents: number;
  withEmail: number;
  errors: number;
}

export function propertyRunSummary(r: PropertyRun): PropertyRunSummary {
  return {
    id: r.id,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    demo: r.demo,
    status: r.status,
    stage: r.stage,
    cities: r.params.cities,
    limit: r.params.limit,
    requestsUsed: r.requestsUsed,
    agents: r.agents.length,
    withEmail: r.agents.filter((a) => a.emails.length).length,
    errors: r.errors.length,
  };
}

export interface PropertySettings {
  state: string;
  cities: string[];
  terms: string[];
  /** Large brokerages: an office under one of these names is marked "Review". */
  brokerages: string[];
}

export const DEFAULT_PROPERTY_SETTINGS: PropertySettings = {
  state: "AZ",
  cities: ["Phoenix", "Mesa", "Gilbert", "Chandler", "Glendale", "Peoria", "Scottsdale"],
  terms: ["real estate agent", "realtor", "real estate team"],
  brokerages: [
    "Keller Williams",
    "RE/MAX",
    "Coldwell Banker",
    "Century 21",
    "eXp Realty",
    "Compass",
    "Berkshire Hathaway",
    "HomeSmart",
    "Realty ONE Group",
    "Redfin",
    "Russ Lyon Sotheby's",
    "Sotheby's International Realty",
    "West USA Realty",
    "My Home Group",
    "Realty Executives",
    "Long Realty",
    "Howard Hanna",
    "Weichert",
    "Better Homes and Gardens",
    "Engel & Völkers",
    "United Real Estate",
    "Real Broker",
    "Opendoor",
    "Offerpad",
  ],
};

/** Property export columns, in this exact order. */
export const PROPERTY_COLUMNS = [
  "Agent",
  "Brokerage",
  "City",
  "State",
  "Email",
  "Email source",
  "Office phone",
  "Website",
  "Score",
  "Licence checked",
  "Listing seen",
  "Status",
  "Email 1",
  "Email 2",
  "Email 3",
  "Reply",
  "Do not contact",
  "Notes",
  "Timezone",
] as const;

/**
 * Requests a search may use: one Google request per city × term (Google bills per request, so each
 * asks for a few results instead of paging). The search stops early once `limit` unique agents are found.
 */
export function propertyEstimate(cities: number, terms: number, limit: number): { queries: number; requests: number; pageSize: number } {
  const queries = Math.max(0, cities * terms);
  const pageSize = queries ? Math.min(20, limit, Math.max(1, Math.ceil((limit * 1.5) / queries))) : 0;
  return { queries, requests: queries, pageSize };
}
