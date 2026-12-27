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
  service: "Google Places" | "Hunter" | "Snov.io" | "JSearch";
  /** null = no counter stored yet ("not tracked"). */
  used: number | null;
  limit: number;
  unit: string;
  note?: string;
  pct: number;
}

export interface ExportEntryInfo {
  id: string;
  tool: "agencies" | "jobs";
  fileName: string;
  url: string;
  runId: string;
  rows: number;
  at: number;
}

export interface DashboardResponse {
  ok: true;
  name: string;
  nextSteps: string[];
  demo: { places: boolean; jsearch: boolean };
  agencies: { saved: number; withEmail: number; decisionMakers: number; runs: number; lastRunAt: number | null };
  jobs: { companies: number; jobA: number; jobB: number; runs: number; lastRunAt: number | null; jsearchUsed: number; jsearchLimit: number };
  usage: UsageBar[];
  exports: ExportEntryInfo[];
}
