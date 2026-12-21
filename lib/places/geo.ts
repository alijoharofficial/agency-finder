import type { GridCell, LatLng } from "@/lib/types";

export const KM_PER_MILE = 1.609344;
const EARTH_RADIUS_KM = 6371.0088;

export const milesToKm = (mi: number) => mi * KM_PER_MILE;
export const milesToMeters = (mi: number) => mi * KM_PER_MILE * 1000;

const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance in km. */
export function haversineKm(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Offset a point by dx (east) / dy (north) km. Accurate enough for < 100 km. */
export function offsetKm(origin: LatLng, dxKm: number, dyKm: number): LatLng {
  const lat = origin.lat + dyKm / 110.574;
  const lng = origin.lng + dxKm / (111.32 * Math.cos(toRad(origin.lat)));
  return { lat, lng };
}

/**
 * Cover a circle with overlapping sub-circles on a hex lattice.
 * Lattice spacing = r·√3 guarantees full plane coverage by circles of radius r
 * (neighbouring circles overlap). Only cells whose centre is inside the main circle are kept.
 */
export function generateGrid(center: LatLng, radiusKm: number, cellRadiusKm: number): GridCell[] {
  if (!(radiusKm > 0) || !(cellRadiusKm > 0)) return [];
  // If the whole circle fits in one cell, a single search is enough.
  if (radiusKm <= cellRadiusKm) {
    return [{ ...center, radiusM: Math.round(radiusKm * 1000) }];
  }
  const spacing = cellRadiusKm * Math.sqrt(3);
  const rowHeight = spacing * (Math.sqrt(3) / 2);
  const rows = Math.ceil(radiusKm / rowHeight);
  const cols = Math.ceil(radiusKm / spacing) + 1;
  const cells: GridCell[] = [];
  for (let r = -rows; r <= rows; r++) {
    const dy = r * rowHeight;
    const shift = Math.abs(r) % 2 === 1 ? spacing / 2 : 0;
    for (let c = -cols; c <= cols; c++) {
      const dx = c * spacing + shift;
      if (Math.hypot(dx, dy) <= radiusKm) {
        const p = offsetKm(center, dx, dy);
        cells.push({ lat: round6(p.lat), lng: round6(p.lng), radiusM: Math.round(cellRadiusKm * 1000) });
      }
    }
  }
  return cells;
}

export interface Estimate {
  cells: number;
  keywords: number;
  pages: number;
  requests: number;
}

export function estimateRequests(
  center: LatLng,
  radiusMiles: number,
  cellKm: number,
  keywordCount: number,
  maxPages: number,
): Estimate {
  const cells = generateGrid(center, milesToKm(radiusMiles), cellKm).length;
  return { cells, keywords: keywordCount, pages: maxPages, requests: cells * keywordCount * maxPages };
}

/** Parse "3.1390, 101.6869" (or with spaces / semicolons). */
export function parseLatLng(input: string): LatLng | null {
  const m = input.trim().match(/^\(?\s*(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)\s*\)?$/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (!isValidLatLng(lat, lng)) return null;
  return { lat, lng };
}

export function isValidLatLng(lat: number, lng: number) {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

function round6(n: number) {
  return Math.round(n * 1e6) / 1e6;
}
