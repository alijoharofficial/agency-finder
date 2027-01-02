// Property Agent Finder: the order of Google searches in a run. Pure (no network). Unit tested.
//
// For each city: every term, following "next page" while Google offers one (max 3 pages), then the
// same terms in 4 smaller areas of that city (north-east, north-west, south-east, south-west), worked
// out from where Google's earlier results were — no extra request is spent on finding the areas.
import type { SearchStep } from "./types";

export const MAX_PAGES = 3;
export const AREA_PAGES = 2;

export function initialQueue(cities: string[], terms: string[]): SearchStep[] {
  return cities.flatMap((city) => [...terms.map((term) => ({ city, term, page: 1 })), { city, term: "", page: 0, planAreas: true as const }]);
}

/** The next page of the same search goes straight after it. */
export function nextPage(step: SearchStep, token: string | undefined): SearchStep | null {
  const max = step.area ? AREA_PAGES : MAX_PAGES;
  if (!token || step.page >= max) return null;
  return { ...step, page: step.page + 1, pageToken: token };
}

const KM_PER_DEG_LAT = 111.32;

/**
 * Four smaller areas inside a city from result locations: the middle of the results, split into
 * quarters. Returns none when there are too few locations to tell where the city is.
 */
export function cityAreas(points: { lat: number; lng: number }[]): NonNullable<SearchStep["area"]>[] {
  if (points.length < 3) return [];
  const lat = points.reduce((n, p) => n + p.lat, 0) / points.length;
  const lng = points.reduce((n, p) => n + p.lng, 0) / points.length;
  const kmPerDegLng = KM_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180);
  const dist = (p: { lat: number; lng: number }) => Math.hypot((p.lat - lat) * KM_PER_DEG_LAT, (p.lng - lng) * kmPerDegLng);
  const sorted = points.map(dist).sort((a, b) => a - b);
  // Typical spread of the results (80th percentile), kept between 4 and 20 km.
  const spread = Math.min(20, Math.max(4, sorted[Math.floor(sorted.length * 0.8)] ?? 8));
  const off = spread / 2;
  const dLat = off / KM_PER_DEG_LAT;
  const dLng = off / kmPerDegLng;
  const radiusM = Math.round(off * 1000);
  return [
    { lat: lat + dLat, lng: lng + dLng, radiusM, label: "north-east" },
    { lat: lat + dLat, lng: lng - dLng, radiusM, label: "north-west" },
    { lat: lat - dLat, lng: lng + dLng, radiusM, label: "south-east" },
    { lat: lat - dLat, lng: lng - dLng, radiusM, label: "south-west" },
  ].map((a) => ({ ...a, lat: Number(a.lat.toFixed(5)), lng: Number(a.lng.toFixed(5)) }));
}

/** Area searches for a city: each term in each smaller area. */
export function areaSteps(city: string, terms: string[], points: { lat: number; lng: number }[]): SearchStep[] {
  return cityAreas(points).flatMap((area) => terms.map((term) => ({ city, term, page: 1, area })));
}

export function stepLabel(s: SearchStep, state: string): string {
  return `"${s.term}" in ${s.city}, ${state}${s.area ? ` (${s.area.label} area)` : ""}${s.page > 1 ? ` — page ${s.page}` : ""}`;
}

export interface RequestBudget {
  /** The most Google requests this search may use. */
  max: number;
  perRun: number;
  dailyLimit: number;
  dailyUsed: number;
  monthlyStartable: number;
  /** Which limit sets the maximum. */
  limitedBy: "your choice" | "per-search limit" | "daily limit" | "monthly limit";
}

/** Requests a new search may use: the smallest of your choice, the per-search, daily and monthly limits. */
export function requestBudget(input: { asked?: number; perRun: number; dailyLimit: number; dailyUsed: number; monthlyStartable: number }): RequestBudget {
  const dailyLeft = Math.max(0, input.dailyLimit - input.dailyUsed);
  const options: [number, RequestBudget["limitedBy"]][] = [
    [input.perRun, "per-search limit"],
    [dailyLeft, "daily limit"],
    [input.monthlyStartable, "monthly limit"],
  ];
  if (input.asked !== undefined && input.asked > 0) options.unshift([input.asked, "your choice"]);
  const [max, limitedBy] = options.reduce((best, o) => (o[0] < best[0] ? o : best));
  return { max: Math.max(0, max), perRun: input.perRun, dailyLimit: input.dailyLimit, dailyUsed: input.dailyUsed, monthlyStartable: input.monthlyStartable, limitedBy };
}
