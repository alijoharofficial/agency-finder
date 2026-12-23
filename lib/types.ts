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
}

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
