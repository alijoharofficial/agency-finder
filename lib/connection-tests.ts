// Client-safe list of "Test connection" buttons and what each one costs.
export const TEST_SERVICES = ["google", "upstash", "jsearch", "hunter", "snov", "serper"] as const;
export type TestService = (typeof TEST_SERVICES)[number];

export const TEST_INFO: Record<TestService, { name: string; cost: string; free: boolean }> = {
  google: { name: "Google Places", cost: "1 Google request (Text Search, 1 result, IDs only). Counted in your Google monthly limit.", free: false },
  upstash: { name: "Upstash Redis", cost: "Free — 1 ping, 1 small write and 1 read.", free: true },
  jsearch: { name: "JSearch", cost: "1 JSearch request from your monthly allowance (saved as a one-search Job Finder run).", free: false },
  hunter: { name: "Hunter", cost: "Free — account info call, no search credits.", free: true },
  snov: { name: "Snov.io", cost: "Free — balance call, no credits.", free: true },
  serper: { name: "Serper", cost: "1 Serper search from your monthly limit.", free: false },
};

export interface TestResult {
  ok: boolean;
  service: TestService;
  /** Short result, e.g. "Google billing is not enabled". */
  title: string;
  /** Next step when it failed (or extra detail when it worked). */
  detail?: string;
  kind?: string;
  used: string;
}
