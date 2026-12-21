import "server-only";

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** Server-only configuration. Never import this from a client component. */
export const config = {
  get placesApiKey() {
    return process.env.GOOGLE_PLACES_API_KEY?.trim() || "";
  },
  get demoMode() {
    return !this.placesApiKey;
  },
  get portalPassword() {
    return process.env.PORTAL_PASSWORD || "";
  },
  get maxRequestsPerRun() {
    return intEnv("MAX_REQUESTS_PER_RUN", 300);
  },
  get maxRequestsPerMonth() {
    return intEnv("MAX_REQUESTS_PER_MONTH", 900);
  },
  /**
   * Google's free monthly allowance for the SKU this app triggers
   * (Text Search with phone/website/rating fields = "Text Search Enterprise").
   * Check current pricing; override with FREE_MONTHLY_REQUESTS.
   */
  get freeMonthlyRequests() {
    return intEnv("FREE_MONTHLY_REQUESTS", 1000);
  },
  get redisUrl() {
    return process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "";
  },
  get redisToken() {
    return process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "";
  },
  get hasRedis() {
    return Boolean(this.redisUrl && this.redisToken);
  },
  /** Days to keep Google Places content for a run (place ids are kept indefinitely). */
  get placesDataTtlDays() {
    return intEnv("PLACES_DATA_TTL_DAYS", 30);
  },
};

export const USER_AGENT =
  "TECH24AgencyFinder/1.0 (+business contact research; respects robots.txt)";

export function currentMonthKey(d = new Date()) {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
