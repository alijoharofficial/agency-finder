// Typed API responses shared by route handlers and the client.
import type { Agency, LeadStatus, RunSummary } from "@/lib/types";

export interface QuotaInfo {
  month: string;
  usedThisMonth: number;
  maxPerRun: number;
  maxPerMonth: number;
  freeMonthly: number;
  remainingMonth: number;
}

export interface StatusResponse {
  placesKeyConnected: boolean;
  demoMode: boolean;
  storage: { kind: "redis" | "memory"; connected: boolean; persistent: boolean };
  sessionSecretSet: boolean;
  quota: QuotaInfo;
  totals: { runs: number; agencies: number; withEmail: number; emails: number };
  recentRuns: RunSummary[];
}

export interface RunsResponse {
  runs: RunSummary[];
}

export interface RunDetailResponse {
  run: RunSummary;
  places: Agency[];
  statuses: Record<string, LeadStatus>;
  /** Places are paged: total stored, and the next offset to request (null when done). */
  total: number;
  nextOffset: number | null;
}

export interface StepResponse {
  run: RunSummary;
  places: Agency[];
  replace?: boolean;
  removed?: string[];
  busy?: boolean;
}

export interface CreateRunResponse {
  run: RunSummary;
}

export interface TestKeyResponse {
  ok: boolean;
  message: string;
}

export interface ApiErrorBody {
  ok: false;
  error: string;
}

export interface ProviderStateInfo {
  provider: "hunter" | "snov" | "serper";
  configured: boolean;
  month: string;
  used: number;
  limit: number;
  left: number;
  unavailable?: { reason: string; at: number };
}

export interface CreditsResponse {
  ok: true;
  providers: ProviderStateInfo[];
  /** false = in-memory store: the ledger resets on restart (connect Upstash Redis). */
  persistent: boolean;
}

export interface UsageBar {
  service: "Google Places" | "Hunter" | "Snov.io" | "JSearch" | "Serper";
  /** "ok": counter read (0 when nothing used yet) · "untracked": no counter exists for this service · "error": Upstash could not be read. */
  state: "ok" | "untracked" | "error";
  used: number;
  limit: number;
  unit: string;
  note?: string;
  pct: number;
  /** ok < 80 % · warn ≥ 80 % · block ≥ 95 % (new searches blocked). */
  level: "ok" | "warn" | "block";
  breakdown?: { label: string; used: number }[];
}

export interface ExportEntryInfo {
  id: string;
  tool: "agencies" | "jobs" | "property";
  fileName: string;
  url: string;
  runId: string;
  rows: number;
  at: number;
  dncRemoved?: number;
}

export type NextStepsByTool = Record<"agencies" | "jobs" | "property", string[]>;

export interface DashboardResponse {
  ok: true;
  name: string;
  nextSteps: NextStepsByTool;
  demo: { places: boolean; jsearch: boolean };
  agencies: { saved: number; withEmail: number; decisionMakers: number; runs: number; lastRunAt: number | null };
  jobs: { companies: number; jobA: number; jobB: number; runs: number; lastRunAt: number | null; jsearchUsed: number; jsearchLimit: number; jsearchState: UsageBar["state"] };
  property: { saved: number; withEmail: number; ready: number; runs: number; lastRunAt: number | null };
  usage: UsageBar[];
  exports: ExportEntryInfo[];
  /** Parts that could not be loaded (the rest of the page still works). */
  errors: string[];
}
