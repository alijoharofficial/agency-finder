import "server-only";
import { config } from "@/lib/config";
import type { GridCell } from "@/lib/types";

export const SEARCH_TEXT_URL = "https://places.googleapis.com/v1/places:searchText";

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
  constructor(message: string, public status: number, public retryable: boolean) {
    super(message);
    this.name = "PlacesApiError";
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
  cell: GridCell;
  pageToken?: string;
  pageSize?: number;
  fieldMask?: string;
  beforeRequest: BeforeRequest;
  afterFailure?: AfterFailure;
  maxRetries?: number;
}): Promise<SearchTextResult> {
  const apiKey = config.placesApiKey;
  if (!apiKey) throw new PlacesApiError("GOOGLE_PLACES_API_KEY is not set", 500, false);

  const body: Record<string, unknown> = {
    textQuery: opts.keyword,
    regionCode: "MY",
    pageSize: opts.pageSize ?? 20,
    locationBias: {
      circle: {
        center: { latitude: opts.cell.lat, longitude: opts.cell.lng },
        radius: Math.min(50000, opts.cell.radiusM),
      },
    },
  };
  if (opts.pageToken) body.pageToken = opts.pageToken;

  const maxRetries = opts.maxRetries ?? 3;
  let attempt = 0;
  for (;;) {
    await opts.beforeRequest();
    let res: Response;
    try {
      res = await fetch(SEARCH_TEXT_URL, {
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
      throw new PlacesApiError(`Network error calling Places API: ${(err as Error).message}`, 0, true);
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
    try {
      const err = (await res.json()) as { error?: { message?: string; status?: string } };
      if (err.error?.message) message = `${message}: ${err.error.message}`;
    } catch {
      /* ignore */
    }
    throw new PlacesApiError(message, res.status, retryable || res.status === 429);
  }
}

function backoff(attempt: number) {
  return Math.min(8000, 500 * 2 ** attempt) + Math.floor(Math.random() * 250);
}
