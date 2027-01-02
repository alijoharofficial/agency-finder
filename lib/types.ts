// Shared, client-safe types. No server imports here.

export type LatLng = { lat: number; lng: number };

export type EmailType = "same-domain" | "free-mail" | "other";

export const LEAD_STATUSES = ["new", "sent", "replied", "not_interested"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const LEAD_STATUS_LABEL: Record<LeadStatus, string> = {
  new: "New",
  sent: "Sent",
  replied: "Replied",
  not_interested: "Not interested",
};

export interface EmailInfo {
  address: string;
  type: EmailType;
  /** true = MX found, false = no MX / domain missing, null = not checked yet / unknown */
  mxValid: boolean | null;
}

export interface Socials {
  linkedin?: string;
  facebook?: string;
  instagram?: string;
}

export type ScanState = "pending" | "done" | "skipped" | "failed" | "blocked";

/** Company email formats we can infer and apply. */
export const EMAIL_PATTERNS = ["{first}", "{first}.{last}", "{f}{last}", "{first}{l}", "{first}_{last}", "{first}{last}", "{f}.{last}", "{last}"] as const;
export type EmailPattern = (typeof EMAIL_PATTERNS)[number];

/** A person named on the company's own website (team / about pages). */
export interface Person {
  name: string;
  title: string;
  email?: string;
  source: "website";
}

export const PROVIDERS = ["hunter", "snov", "serper"] as const;
export type Provider = (typeof PROVIDERS)[number];

export type DmEmailStatus = "verified" | "likely" | "unverified_guess" | "generic" | "none";
export type DmSource = "website" | "serper" | "hunter" | "snov" | "pattern" | "generic";

/** The most relevant person at an agency, and how we reached them. */
export interface DecisionMaker {
  name?: string;
  title?: string;
  linkedin?: string;
  email?: string;
  status: DmEmailStatus;
  /** Where the email (or, without one, the name) came from. */
  source?: DmSource;
  /** Verification status as the provider reported it (e.g. Hunter "valid", "accept_all"). */
  providerStatus?: string;
  mxValid?: boolean | null;
  /** Best generic inbox (hello@ / contact@ before info@ / admin@). */
  genericEmail?: string;
  pattern?: EmailPattern;
  /** One line per waterfall step, for the audit trail. */
  steps: string[];
  enrichedAt: number;
}

/** What the website scan learned beyond emails. */
export interface SiteInfo {
  /** Pages actually fetched (URLs). */
  pagesChecked: string[];
  /** Homepage <title>. */
  title?: string;
  /** HTTP status of the homepage (or the last attempt when it failed). */
  httpStatus?: number;
  finalUrl?: string;
  /** Why no email was found ("no email on site", "blocked 403", "timeout", "contact form only", …). */
  reason?: string;
  agencyKeywords?: boolean;
  hiring?: boolean;
  contactForm?: boolean;
  /** Company email format inferred from personal emails on the site. */
  pattern?: EmailPattern;
  scannedAt?: number;
}

export interface Agency {
  placeId: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  distanceKm: number;
  phone?: string;
  intlPhone?: string;
  website?: string;
  rating?: number;
  reviewCount?: number;
  mapsUrl?: string;
  businessStatus?: string;
  keywords: string[];
  emails: EmailInfo[];
  socials: Socials;
  scan: ScanState;
  scanNote?: string;
  people?: Person[];
  site?: SiteInfo;
  /** 0–100, used to order enrichment. */
  leadScore?: number;
  dm?: DecisionMaker;
  /** Emails found on the website that failed the shared email rules (with the reason). */
  rejectedEmails?: { address: string; reason: string }[];
}

export const STAGES = ["grid", "searching", "cleaning", "scanning", "checking", "done"] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABEL: Record<Stage, string> = {
  grid: "Grid",
  searching: "Searching",
  cleaning: "Cleaning",
  scanning: "Scanning websites",
  checking: "Checking emails",
  done: "Done",
};

export interface RunParams {
  center: LatLng;
  radiusMiles: number;
  keywords: string[];
  scanWebsites: boolean;
  skipPrevious: boolean;
  /** Max result pages per (cell, keyword) query: 1–3 */
  maxPages: number;
  /** Radius of each search sub-circle in km */
  cellKm: number;
}

export interface GridCell extends LatLng {
  radiusM: number;
}

export interface SearchTask {
  cell: number;
  keyword: string;
  page: number;
  pageToken?: string;
}

export type RunStatus = "running" | "done" | "stopped" | "error";

export interface RunCounts {
  /** Raw results returned by Google (incl. duplicates) */
  raw: number;
  /** Unique places kept (inside radius, open, not previously seen) */
  kept: number;
  droppedClosed: number;
  droppedOutside: number;
  droppedPrevious: number;
  withWebsite: number;
  scanned: number;
  withEmail: number;
  emails: number;
  /** Agencies with a named decision-maker (recounted when an enrichment finishes). */
  decisionMakers?: number;
}

export type JobKind = "scan" | "enrich";
export type JobStatus = "running" | "done" | "stopped" | "error";

export interface JobStats {
  /** Sites scanned / agencies enriched in this job */
  processed: number;
  emailsFound: number;
  sitesWithEmail: number;
  peopleFound: number;
  decisionMakers: number;
  verified: number;
  likely: number;
  guesses: number;
  generic: number;
  credits: Partial<Record<"hunter" | "snov" | "serper", number>>;
}

/** A follow-up job on a finished run (website email scan or decision-maker enrichment). */
export interface JobSummary {
  kind: JobKind;
  status: JobStatus;
  total: number;
  done: number;
  startedAt: number;
  finishedAt?: number;
  stats: JobStats;
  error?: string;
}

export interface Job extends JobSummary {
  queue: string[];
}

export const emptyJobStats = (): JobStats => ({
  processed: 0,
  emailsFound: 0,
  sitesWithEmail: 0,
  peopleFound: 0,
  decisionMakers: 0,
  verified: 0,
  likely: 0,
  guesses: 0,
  generic: 0,
  credits: {},
});

export interface RunSummary {
  id: string;
  createdAt: number;
  updatedAt: number;
  params: RunParams;
  demo: boolean;
  stage: Stage;
  status: RunStatus;
  requestsUsed: number;
  requestsPlanned: number;
  /** Why searching stopped early: our caps, Google's own quota (429) or a key/permission error. */
  capHit?: "run" | "month" | "google" | "auth";
  capMessage?: string;
  counts: RunCounts;
  progress: { tasksDone: number; tasksTotal: number; scanDone: number; scanTotal: number; mxDone: number; mxTotal: number };
  log: { at: number; msg: string; level?: "info" | "warn" | "error" }[];
  error?: string;
  job?: JobSummary;
}

export interface Run extends RunSummary {
  cells: GridCell[];
  tasks: SearchTask[];
  taskCursor: number;
  scanQueue: string[];
  scanCursor: number;
  mxQueue: string[];
  mxCursor: number;
  mx: Record<string, boolean | null>;
  /** Every place id seen in this run (kept or dropped) — used for unique counts. */
  seenIds: string[];
  /** Cleaning works through stored place ids in small batches. */
  cleanQueue?: string[];
  cleanCursor?: number;
  cleanRemoved?: number;
  /** [placeId, reviewCount] of places to scan, collected while cleaning. */
  scanCandidates?: [string, number][];
  job?: Job;
}

export function toSummary(run: Run): RunSummary {
  return {
    id: run.id,
    createdAt: run.createdAt,
    updatedAt: run.updatedAt,
    params: run.params,
    demo: run.demo,
    stage: run.stage,
    status: run.status,
    requestsUsed: run.requestsUsed,
    requestsPlanned: run.requestsPlanned,
    capHit: run.capHit,
    capMessage: run.capMessage,
    counts: run.counts,
    progress: run.progress,
    log: run.log,
    error: run.error,
    job: run.job ? jobSummary(run.job) : undefined,
  };
}

export function jobSummary(job: Job): JobSummary {
  return {
    kind: job.kind,
    status: job.status,
    total: job.total,
    done: job.done,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    stats: job.stats,
    error: job.error,
  };
}

export const DEFAULT_KEYWORDS = [
  "digital marketing agency",
  "advertising agency",
  "social media agency",
  "SEO agency",
  "branding agency",
  "performance marketing agency",
  "agensi pemasaran digital",
  "agensi pengiklanan",
];

export const DEFAULT_CENTER: LatLng = { lat: 3.139, lng: 101.6869 };
