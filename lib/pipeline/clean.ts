import { haversineKm } from "@/lib/places/geo";
import type { Agency, LatLng } from "@/lib/types";

/** Minimal shape of a Google place we need (keeps this module free of server imports). */
export interface RawPlace {
  id: string;
  displayName?: { text: string };
  formattedAddress?: string;
  location?: { latitude: number; longitude: number };
  nationalPhoneNumber?: string;
  internationalPhoneNumber?: string;
  websiteUri?: string;
  rating?: number;
  userRatingCount?: number;
  googleMapsUri?: string;
  businessStatus?: string;
}

export type DropReason = "closed" | "outside" | "no-location";

export function toAgency(p: RawPlace, center: LatLng, keyword: string): Agency | null {
  if (!p.id || !p.location) return null;
  const loc = { lat: p.location.latitude, lng: p.location.longitude };
  return {
    placeId: p.id,
    name: p.displayName?.text?.trim() || "(unnamed)",
    address: p.formattedAddress ?? "",
    lat: loc.lat,
    lng: loc.lng,
    distanceKm: Math.round(haversineKm(center, loc) * 100) / 100,
    phone: p.nationalPhoneNumber,
    intlPhone: p.internationalPhoneNumber,
    website: normaliseWebsite(p.websiteUri),
    rating: p.rating,
    reviewCount: p.userRatingCount,
    mapsUrl: p.googleMapsUri,
    businessStatus: p.businessStatus,
    keywords: [keyword],
    emails: [],
    socials: {},
    scan: "pending",
  };
}

/** Why a place should be dropped, or null to keep it. */
export function dropReason(p: RawPlace, center: LatLng, radiusKm: number): DropReason | null {
  if (p.businessStatus === "CLOSED_PERMANENTLY") return "closed";
  if (!p.location) return "no-location";
  const d = haversineKm(center, { lat: p.location.latitude, lng: p.location.longitude });
  if (d > radiusKm) return "outside";
  return null;
}

/**
 * Deduplicate by place id. Later sightings refresh Places fields and merge matched keywords,
 * while scan results already gathered are preserved.
 */
export function dedupePlaces(existing: Agency[], incoming: Agency[]): Agency[] {
  const map = new Map<string, Agency>();
  for (const a of existing) map.set(a.placeId, a);
  for (const a of incoming) {
    const prev = map.get(a.placeId);
    if (!prev) {
      map.set(a.placeId, a);
      continue;
    }
    map.set(a.placeId, {
      ...prev,
      ...a,
      keywords: [...new Set([...prev.keywords, ...a.keywords])],
      emails: prev.emails.length ? prev.emails : a.emails,
      socials: { ...a.socials, ...prev.socials },
      scan: prev.scan !== "pending" ? prev.scan : a.scan,
      scanNote: prev.scanNote ?? a.scanNote,
    });
  }
  return [...map.values()];
}

export function normaliseWebsite(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(url);
    const u = new URL(hasScheme ? url : `https://${url}`);
    if (u.protocol !== "http:" && u.protocol !== "https:") return undefined;
    // Drop tracking params Google sometimes appends.
    for (const k of [...u.searchParams.keys()]) if (/^utm_/i.test(k)) u.searchParams.delete(k);
    return u.toString();
  } catch {
    return undefined;
  }
}

/** Default lead ordering: same-domain email first, then review count desc. */
export function defaultSort(a: Agency, b: Agency): number {
  const rank = (x: Agency) =>
    x.emails.some((e) => e.type === "same-domain") ? 0 : x.emails.length ? 1 : 2;
  const r = rank(a) - rank(b);
  if (r !== 0) return r;
  return (b.reviewCount ?? 0) - (a.reviewCount ?? 0);
}
