import "server-only";
import { config } from "@/lib/config";
import type { GridCell } from "@/lib/types";
import { classifyPlacesError, STOPPING_KINDS, type PlacesErrorBody, type PlacesErrorKind } from "./errors";

export const SEARCH_TEXT_URL = "https://places.googleapis.com/v1/places:searchText";

/** Local testing against a mock server only: needs both PLACES_BASE_URL and ALLOW_PLACES_BASE_URL=1 (never set on Vercel). */
function searchTextUrl(): string {
  const base = process.env.PLACES_BASE_URL?.trim().replace(/\/$/, "");
  return base && process.env.ALLOW_PLACES_BASE_URL === "1" ? `${base}/v1/places:searchText` : SEARCH_TEXT_URL;
}

export const FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.location",
  "places.nationalPhoneNumber",
  "places.internationalPhoneNumber",
  "places.websiteUri",
  "places.rating",
  "places.userRatingCount",
  "places.googleMapsUri",
  "places.businessStatus",
  "nextPageToken",
].join(",");

export interface GooglePlace {
  id: string;
  displayName?: { text: string; languageCode?: string };
  formattedAddress?: string;
  location?: { latitude: number; longitude: number };
  nationalPhoneNumber?: string;
  internationalPhoneNumber?: string;
  websiteUri?: string;
  rating?: number;
  userRatingCount?: number;
  googleMapsUri?: string;
  businessStatus?: "OPERATIONAL" | "CLOSED_TEMPORARILY" | "CLOSED_PERMANENTLY" | string;
}

export interface SearchTextResult {
  places: GooglePlace[];
  nextPageToken?: string;
}

export class PlacesApiError extends Error {
  public kind: PlacesErrorKind;
  constructor(
    message: string,
    public status: number,
    public retryable: boolean,
    kind?: PlacesErrorKind,
  ) {
    super(message);
    this.name = "PlacesApiError";
    this.kind = kind ?? classifyPlacesError(status);
  }
  /** True when the whole run should stop (bad key, billing, API off, quota). */
  get stops(): boolean {
    return STOPPING_KINDS.includes(this.kind);
  }
}

/** Called before every HTTP attempt; must throw to abort (e.g. when a cap is reached). */
export type BeforeRequest = () => Promise<void>;
/** Called after an attempt that did not succeed, so the reserved slot can be given back. */
export type AfterFailure = () => Promise<void>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Places API (New) Text Search with exponential backoff on 5xx / network errors.
 * 429 (quota exceeded) is NOT retried: retrying a daily quota only burns time.
 * Every attempt is reserved through `beforeRequest`; failed attempts are handed back through
 * `afterFailure`, so only successful requests count toward the caps.
 */
export async function searchText(opts: {
  keyword: string;
  pageToken?: string;
  pageSize?: number;
  fieldMask?: string;
  /** Default "MY" (Agency Finder / Job Finder). Property Agent Finder uses "US". */
  regionCode?: string;
  /** Omit for a plain text query (e.g. "realtor in Mesa, AZ"). */
  cell?: GridCell;
  beforeRequest: BeforeRequest;
  afterFailure?: AfterFailure;
  maxRetries?: number;
}): Promise<SearchTextResult> {
  const apiKey = config.placesApiKey;
  if (!apiKey) throw new PlacesApiError("GOOGLE_PLACES_API_KEY is not set", 500, false, "no_key");

  const body: Record<string, unknown> = {
    textQuery: opts.keyword,
    regionCode: opts.regionCode ?? "MY",
    pageSize: opts.pageSize ?? 20,
  };
  if (opts.cell) {
    body.locationBias = {
      circle: {
        center: { latitude: opts.cell.lat, longitude: opts.cell.lng },
        radius: Math.min(50000, opts.cell.radiusM),
      },
    };
  }
  if (opts.pageToken) body.pageToken = opts.pageToken;

  const maxRetries = opts.maxRetries ?? 3;
  let attempt = 0;
  for (;;) {
    await opts.beforeRequest();
    let res: Response;
    try {
      res = await fetch(searchTextUrl(), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": apiKey,
          "X-Goog-FieldMask": opts.fieldMask ?? FIELD_MASK,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
        cache: "no-store",
      });
    } catch (err) {
      await opts.afterFailure?.();
      if (attempt < maxRetries) {
        await sleep(backoff(attempt++));
        continue;
      }
      throw new PlacesApiError(`Network error calling Places API: ${(err as Error).message}`, 0, true, "network");
    }

    if (res.ok) {
      const json = (await res.json()) as SearchTextResult;
      return { places: json.places ?? [], nextPageToken: json.nextPageToken || undefined };
    }

    await opts.afterFailure?.();
    const retryable = res.status >= 500;
    if (retryable && attempt < maxRetries) {
      await res.body?.cancel();
      await sleep(backoff(attempt++));
      continue;
    }
    let message = `Places API error ${res.status}`;
    let errBody: PlacesErrorBody | null = null;
    try {
      errBody = (await res.json()) as PlacesErrorBody;
      if (errBody?.error?.message) message = `${message}: ${errBody.error.message}`;
    } catch {
      /* ignore */
    }
    throw new PlacesApiError(message, res.status, retryable || res.status === 429, classifyPlacesError(res.status, errBody));
  }
}

function backoff(attempt: number) {
  return Math.min(8000, 500 * 2 ** attempt) + Math.floor(Math.random() * 250);
}
