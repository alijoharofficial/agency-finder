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

export type EmailType = "Personal" | "Team" | "Office";
export const EMAIL_CHECK_LABEL = "Format and domain checked";

/**
 * An agent saved permanently (pa:agents). Every field except placeId, city/term (your search) and
 * your own fields comes from the agent's own website — nothing from Google is stored here.
 */
export interface SavedAgent {
  placeId: string;
  /** Person named on the website (only when the site names exactly one agent). */
  agentName?: string;
  /** Business / site name published on the website (JSON-LD, og:site_name or page title). */
  siteName?: string;
  brokerage?: string;
  city: string;
  state: string;
  term: string;
  email: string;
  emailType: EmailType;
  /** Page the email was published on. */
  emailPage: string;
  emailCheck: typeof EMAIL_CHECK_LABEL;
  /** Phone published on the website (tel: link or JSON-LD), blank if none. */
  phone?: string;
  /** Website as it loaded (after redirects). */
  website: string;
  siteKey: string;
  homeSearch: boolean;
  leadForm: boolean;
  agentsListed: number;
  pages: number;
  review: boolean;
  reviewReason?: string;
  score: number;
  scoreLines: ScoreLine[];
  foundAt: number;
  runId: string;
  demo?: boolean;
  /** Saved by an earlier version of this tool (before email-only runs); kept until it expires. */
  legacy?: boolean;
}

export type PropertyAgentRow = SavedAgent & AgentUserFields & { doNotContact: boolean };

// ─── Seen list ───────────────────────────────────────────────────────────────────────────

export const SEEN_RESULTS = ["shown", "no_email", "website_error", "duplicate"] as const;
export type SeenResult = (typeof SEEN_RESULTS)[number];

/** One seen Place ID (pa:seen). Only the Place ID comes from Google. */
export interface SeenEntry {
  r: SeenResult;
  at: number;
  /** Website checks so far (website_error is retried until 3). */
  n: number;
  /** Short reason: "no website", "contact form only", "HTTP 500", "same email as …". */
  why?: string;
}

export const WEBSITE_ERROR_TRIES = 3;

export interface SeenStats {
  total: number;
  byResult: Record<SeenResult, number>;
}

// ─── Runs ────────────────────────────────────────────────────────────────────────────────

/** One Google search in the plan: a page of "term in city", optionally biased to a smaller area. */
export interface SearchStep {
  city: string;
  term: string;
  page: number;
  pageToken?: string;
  area?: { lat: number; lng: number; radiusM: number; label: string };
  /** Marker (no request): plan this city's smaller areas from the locations seen so far. */
  planAreas?: true;
}

/** A Google result waiting for its website check (kept only inside the run, 30 days). */
export interface Candidate {
  placeId: string;
  website: string;
  city: string;
  term: string;
  /** Earlier website checks (website_error retries). */
  tries: number;
}

export interface RunCounters {
  /** Google results looked at. */
  checked: number;
  newWithEmail: number;
  noEmail: number;
  noWebsite: number;
  alreadySeen: number;
  websiteErrors: number;
  duplicates: number;
  doNotContact: number;
}

export const EMPTY_COUNTERS: RunCounters = { checked: 0, newWithEmail: 0, noEmail: 0, noWebsite: 0, alreadySeen: 0, websiteErrors: 0, duplicates: 0, doNotContact: 0 };

export interface PropertyRunError {
  query: string;
  kind: string;
  message: string;
  fix?: string;
  at: number;
}

export interface PropertyRun {
  id: string;
  /** 2 = email-only runs with the seen list. Runs without it are from the earlier version (read-only). */
  version?: 2;
  createdAt: number;
  updatedAt: number;
  demo: boolean;
  status: "running" | "done" | "stopped" | "error";
  stage: "work" | "done";
  params: { cities: string[]; terms: string[]; limit: ResultLimit; state: string; maxRequests: number };
  /** Searches still to run, in order. */
  queue: SearchStep[];
  /** Result locations per city (to plan smaller areas without another request). */
  cityPoints: Record<string, { lat: number; lng: number }[]>;
  /** Cities whose smaller areas were already added to the queue. */
  areasPlanned: string[];
  candidates: Candidate[];
  candCursor: number;
  counters: RunCounters;
  requestsUsed: number;
  /** Place IDs of the agents saved in this run, in the order found. */
  newIds: string[];
  errors: PropertyRunError[];
  stopReason?: string;
  summary?: string;
  suggestion?: string;
  log: { at: number; level: "info" | "warn" | "error"; message: string }[];
  // Earlier-version fields (read-only runs)
  agents?: LegacyAgent[];
}

/** Agent saved by the earlier version (inside its run, expires after 30 days). */
export type LegacyAgent = PropertyAgent;

export interface PropertyRunSummary {
  id: string;
  createdAt: number;
  updatedAt: number;
  demo: boolean;
  status: PropertyRun["status"];
  stage: string;
  cities: string[];
  limit: ResultLimit;
  requestsUsed: number;
  agents: number;
  withEmail: number;
  errors: number;
  version?: 2;
}

export function propertyRunSummary(r: PropertyRun): PropertyRunSummary {
  const legacy = r.version !== 2;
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
    agents: legacy ? (r.agents?.length ?? 0) : r.newIds.length,
    withEmail: legacy ? (r.agents?.filter((a) => a.emails.length).length ?? 0) : r.newIds.length,
    errors: r.errors.length,
    version: r.version,
  };
}

export interface PropertySettings {
  state: string;
  cities: string[];
  terms: string[];
  /** Google requests one search may use (you can lower it per search). */
  maxRequestsPerRun: number;
  /** Google requests this tool may use per day (Arizona date). */
  dailyRequestLimit: number;
  /** Large brokerages: an office under one of these names is marked "Review". */
  brokerages: string[];
}

export const DEFAULT_PROPERTY_SETTINGS: PropertySettings = {
  state: "AZ",
  maxRequestsPerRun: 10,
  dailyRequestLimit: 30,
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

/** Table and export columns, in this exact order. */
export const PROPERTY_COLUMNS = [
  "Agent",
  "Brokerage",
  "City",
  "Email",
  "Email type",
  "Email source page",
  "Office phone",
  "Website",
  "Score",
  "Licence checked",
  "Listing seen",
  "Status",
  "Notes",
] as const;
