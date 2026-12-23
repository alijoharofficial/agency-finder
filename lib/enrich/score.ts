// Lead score (0–100) used to decide which agencies to enrich first. Pure; unit tested.
import type { Agency } from "@/lib/types";

export interface ScoreBreakdown {
  website: number;
  reviews: number;
  rating: number;
  agencyKeywords: number;
  hiring: number;
  nearby: number;
}

export function scoreBreakdown(a: Agency): ScoreBreakdown {
  const reviews = a.reviewCount ?? 0;
  // A website counts as working once a scan reached it; before any scan, having one counts.
  const working = Boolean(a.website) && (a.scan === "done" || (a.scan === "pending" && !a.site));
  return {
    website: working ? 20 : 0,
    reviews: reviews >= 10 && reviews <= 200 ? 20 : 0,
    rating: (a.rating ?? 0) >= 4.3 ? 10 : 0,
    agencyKeywords: a.site?.agencyKeywords ? 20 : 0,
    hiring: a.site?.hiring ? 15 : 0,
    nearby: a.distanceKm <= 5 ? 15 : 0,
  };
}

export function leadScore(a: Agency): number {
  const b = scoreBreakdown(a);
  return Math.min(100, b.website + b.reviews + b.rating + b.agencyKeywords + b.hiring + b.nearby);
}
