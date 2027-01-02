// Google Places error classification: one clear message and next step per failure type.
// Pure (no server-only import) so it can be unit tested and shared with route handlers.

export type PlacesErrorKind = "billing" | "invalid_key" | "api_disabled" | "key_restricted" | "quota" | "network" | "no_key" | "other";

export interface PlacesErrorInfo {
  kind: PlacesErrorKind;
  title: string;
  /** What to do next. */
  fix: string;
  /** title + fix, for logs and toasts. */
  text: string;
}

const FIX: Record<PlacesErrorKind, [string, string]> = {
  billing: [
    "Google billing is not enabled",
    "Open Google Cloud Console → Billing and link a billing account to this project. The free monthly credit still applies; Finder.io stops at your monthly limit.",
  ],
  invalid_key: ["Google API key is not valid", "Copy the key again from Google Cloud Console → APIs & Services → Credentials and update GOOGLE_PLACES_API_KEY in Vercel, then redeploy."],
  api_disabled: ["Places API (New) is not enabled", 'Open Google Cloud Console → APIs & Services → Library, search "Places API (New)" and click Enable. It can take a few minutes.'],
  key_restricted: [
    "The API key is restricted",
    'In Google Cloud Console → Credentials, edit the key: under API restrictions allow "Places API (New)", and under Application restrictions choose "None" (calls come from the Vercel server, not a browser).',
  ],
  quota: ["Google quota reached", "Google refused the request (429). Wait for the daily quota to reset (midnight Pacific) or raise the quota in Google Cloud Console → Quotas."],
  network: ["Network error", "Google could not be reached. Try again in a minute; if it keeps failing, check Google Cloud status."],
  no_key: ["No Google API key", "Add GOOGLE_PLACES_API_KEY in Vercel → Settings → Environment Variables and redeploy. Until then searches use demo data."],
  other: ["Google request failed", "Try again. If it keeps failing, use Settings → Test connection and check the message."],
};

export function placesErrorInfo(kind: PlacesErrorKind, detail?: string): PlacesErrorInfo {
  const [title, fix] = FIX[kind];
  return { kind, title, fix, text: `${title}${detail ? ` (${detail})` : ""}. ${fix}` };
}

export interface PlacesErrorBody {
  error?: { message?: string; status?: string; details?: { reason?: string }[] };
}

/** Classify a Places API (New) error from its HTTP status and error body. */
export function classifyPlacesError(status: number, body?: PlacesErrorBody | null): PlacesErrorKind {
  if (status === 0) return "network";
  if (status === 429) return "quota";
  const msg = (body?.error?.message ?? "").toLowerCase();
  const reasons = (body?.error?.details ?? []).map((d) => (d.reason ?? "").toUpperCase());
  const has = (r: string) => reasons.includes(r);
  if (has("BILLING_DISABLED") || /billing/.test(msg)) return "billing";
  if (has("API_KEY_INVALID") || /api key not valid|invalid api key/.test(msg)) return "invalid_key";
  if (has("SERVICE_DISABLED") || /has not been used in project|is disabled|not enabled/.test(msg)) return "api_disabled";
  if (has("API_KEY_SERVICE_BLOCKED") || has("API_KEY_HTTP_REFERRER_BLOCKED") || has("API_KEY_IP_ADDRESS_BLOCKED") || /are blocked|referer|referrer/.test(msg)) return "key_restricted";
  if (status === 401 || status === 403) return "invalid_key";
  if (has("RATE_LIMIT_EXCEEDED") || /quota/.test(msg)) return "quota";
  return "other";
}

/** Kinds that stop a whole run (retrying would fail the same way). */
export const STOPPING_KINDS: PlacesErrorKind[] = ["billing", "invalid_key", "api_disabled", "key_restricted", "quota", "no_key"];

export function explainPlacesError(e: { kind: PlacesErrorKind; message: string }): PlacesErrorInfo {
  return placesErrorInfo(e.kind, e.kind === "other" || e.kind === "network" ? e.message : undefined);
}
