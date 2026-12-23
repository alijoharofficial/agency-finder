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
