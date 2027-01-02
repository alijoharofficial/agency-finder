import "server-only";
import { config } from "@/lib/config";
import type { EmailPattern } from "@/lib/types";
import { EMAIL_PATTERNS } from "@/lib/types";
import { ProviderError, readJson, TIMEOUT_MS } from "./common";

const BASE = "https://api.hunter.io/v2";

export interface FoundEmail {
  email: string;
  /** Provider's own verification status (valid, accept_all, unknown, invalid…) */
  status?: string;
  score?: number;
  name?: string;
  title?: string;
  linkedin?: string;
}

export interface HunterDomainResult {
  pattern?: EmailPattern;
  people: FoundEmail[];
}

async function call(path: string, params: Record<string, string>): Promise<Record<string, unknown>> {
  const url = new URL(`${BASE}${path}`);
  for (const [k, v] of Object.entries(params)) if (v) url.searchParams.set(k, v);
  url.searchParams.set("api_key", config.hunterApiKey);
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  const json = (await readJson(res)) as { data?: Record<string, unknown>; errors?: { details?: string; id?: string }[]; text?: string };
  if (!res.ok) {
    const e = json.errors?.[0];
    throw new ProviderError("hunter", res.status, `Hunter ${res.status}: ${e?.details ?? e?.id ?? json.text ?? "request failed"}`);
  }
  return json.data ?? {};
}

/** Email Finder: a person's email at a domain (1 credit only when an email is found). */
export async function hunterEmailFinder(domain: string, name: { first: string; last?: string; full: string }): Promise<FoundEmail | null> {
  const d = await call("/email-finder", name.last ? { domain, first_name: name.first, last_name: name.last } : { domain, full_name: name.full });
  if (!d.email) return null;
  const v = d.verification as { status?: string } | undefined;
  return {
    email: String(d.email).toLowerCase(),
    status: v?.status ?? undefined,
    score: typeof d.score === "number" ? d.score : undefined,
    title: typeof d.position === "string" ? d.position : undefined,
    linkedin: typeof d.linkedin_url === "string" ? d.linkedin_url : undefined,
  };
}

/** Domain Search filtered to senior/executive people (default departments: management, marketing). Pass "" to drop a filter. */
export async function hunterDomainSearch(domain: string, department = "management,marketing", seniority = "executive,senior"): Promise<HunterDomainResult> {
  const d = await call("/domain-search", { domain, seniority, department, limit: "10" });
  const emails = (d.emails as Record<string, unknown>[] | undefined) ?? [];
  const pattern = typeof d.pattern === "string" && (EMAIL_PATTERNS as readonly string[]).includes(d.pattern) ? (d.pattern as EmailPattern) : undefined;
  return {
    pattern,
    people: emails
      .filter((e) => typeof e.value === "string")
      .map((e) => ({
        email: String(e.value).toLowerCase(),
        status: (e.verification as { status?: string } | undefined)?.status,
        score: typeof e.confidence === "number" ? e.confidence : undefined,
        name: [e.first_name, e.last_name].filter(Boolean).join(" ") || undefined,
        title: typeof e.position === "string" ? e.position : undefined,
        linkedin: typeof e.linkedin === "string" && e.linkedin ? String(e.linkedin) : undefined,
      })),
  };
}

/** Account info (free call) — used by the Settings "Test" button. */
export async function hunterAccount(): Promise<string> {
  const d = await call("/account", {});
  const plan = (d.plan_name as string) ?? "unknown plan";
  const req = d.requests as { searches?: { used?: number; available?: number } } | undefined;
  const s = req?.searches;
  return `Hunter key works (${plan}${s ? `, ${s.used ?? 0}/${s.available ?? "?"} searches used` : ""}).`;
}
