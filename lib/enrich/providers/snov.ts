import "server-only";
import { config } from "@/lib/config";
import type { FoundEmail } from "./hunter";
import { ProviderError, readJson, TIMEOUT_MS } from "./common";

const BASE = "https://api.snov.io";
let token: { value: string; expiresAt: number } | null = null;

async function accessToken(): Promise<string> {
  if (token && token.expiresAt > Date.now() + 60_000) return token.value;
  const res = await fetch(`${BASE}/v1/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: config.snovClientId, client_secret: config.snovClientSecret }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  const json = (await readJson(res)) as { access_token?: string; expires_in?: number; message?: string; error_description?: string };
  if (!res.ok || !json.access_token) {
    throw new ProviderError("snov", res.status === 200 ? 401 : res.status, `Snov.io auth failed: ${json.error_description ?? json.message ?? `HTTP ${res.status}`}`);
  }
  token = { value: json.access_token, expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000 };
  return token.value;
}

async function api(method: "GET" | "POST", path: string, body?: unknown): Promise<unknown> {
  const t = await accessToken();
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${t}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  const json = await readJson(res);
  if (!res.ok) {
    const j = json as { message?: string; errors?: unknown; text?: string };
    throw new ProviderError("snov", res.status, `Snov.io ${res.status}: ${j.message ?? (j.errors ? JSON.stringify(j.errors).slice(0, 120) : j.text ?? "request failed")}`);
  }
  return json;
}

function findKey(v: unknown, key: string, depth = 0): unknown {
  if (!v || typeof v !== "object" || depth > 6) return undefined;
  const o = v as Record<string, unknown>;
  if (key in o) return o[key];
  for (const x of Object.values(o)) {
    const r = findKey(x, key, depth + 1);
    if (r !== undefined) return r;
  }
  return undefined;
}

/** Collect {email, status} objects from Snov's result payload, whatever its nesting. */
export function parseSnovEmails(json: unknown): FoundEmail[] {
  const out: FoundEmail[] = [];
  const visit = (v: unknown, depth = 0) => {
    if (!v || typeof v !== "object" || depth > 8) return;
    if (Array.isArray(v)) return v.forEach((x) => visit(x, depth + 1));
    const o = v as Record<string, unknown>;
    if (typeof o.email === "string" && o.email.includes("@")) {
      const status = [o.smtp_status, o.email_status, o.status, (o.verification as { status?: string } | undefined)?.status].find((s) => typeof s === "string") as string | undefined;
      out.push({ email: o.email.toLowerCase(), status });
    }
    for (const x of Object.values(o)) visit(x, depth + 1);
  };
  visit(json);
  return out;
}

/** Email finder by name + domain (async task: start, then poll the result briefly). */
export async function snovEmailFinder(domain: string, name: { first: string; last?: string }): Promise<FoundEmail | null | "pending"> {
  const start = await api("POST", "/v2/emails-by-domain-by-name/start", {
    rows: [{ first_name: name.first, last_name: name.last ?? "", domain }],
  });
  const hash = findKey(start, "task_hash");
  if (typeof hash !== "string") throw new ProviderError("snov", 500, "Snov.io did not return a task id");
  for (let i = 0; i < 4; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const res = await api("GET", `/v2/emails-by-domain-by-name/result?task_hash=${encodeURIComponent(hash)}`);
    const status = String(findKey(res, "status") ?? "");
    if (/progress|pending|processing/i.test(status)) continue;
    const emails = parseSnovEmails(res).filter((e) => !/not.?valid|invalid/i.test(e.status ?? ""));
    return emails.find((e) => /valid/i.test(e.status ?? "")) ?? emails[0] ?? null;
  }
  return "pending";
}

/** Credit balance (free call) — used by the Settings "Test" button. */
export async function snovBalance(): Promise<string> {
  const json = await api("GET", "/v1/get-balance");
  const balance = findKey(json, "balance");
  return `Snov.io credentials work${balance !== undefined ? ` (balance: ${balance} credits)` : ""}.`;
}
