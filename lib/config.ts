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
    return intEnv("MAX_REQUESTS_PER_RUN", 400);
  },
  get maxRequestsPerMonth() {
    return intEnv("MAX_REQUESTS_PER_MONTH", 1000);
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
  // Decision-maker enrichment providers (all optional)
  get hunterApiKey() {
    return process.env.HUNTER_API_KEY?.trim() || "";
  },
  get snovClientId() {
    return process.env.SNOV_CLIENT_ID?.trim() || "";
  },
  get snovClientSecret() {
    return process.env.SNOV_CLIENT_SECRET?.trim() || "";
  },
  get serperApiKey() {
    return process.env.SERPER_API_KEY?.trim() || "";
  },
  get hunterMonthlyLimit() {
    return intEnv("HUNTER_MONTHLY_LIMIT", 50);
  },
  get snovMonthlyLimit() {
    return intEnv("SNOV_MONTHLY_LIMIT", 50);
  },
  get serperMonthlyLimit() {
    return intEnv("SERPER_MONTHLY_LIMIT", 300);
  },
  /** Days to keep Google Places content for a run (place ids are kept indefinitely). */
  get placesDataTtlDays() {
    return intEnv("PLACES_DATA_TTL_DAYS", 30);
  },
};

export const USER_AGENT =
  "TECH24ResourcePitcher/1.0 (+business contact research; respects robots.txt)";

/** Token matched against robots.txt rules (we still honour robots.txt). */
export const BOT_TOKEN = "TECH24ResourcePitcher";

/** Real-browser headers for website scans: many agency sites block unknown user agents. */
export const BROWSER_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-MY,en-GB;q=0.9,en;q=0.8,ms;q=0.7",
};

export function currentMonthKey(d = new Date()) {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
