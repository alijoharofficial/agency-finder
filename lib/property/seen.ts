import "server-only";
import { getStore } from "@/lib/storage";
import { listLegacyAgents } from "./store";
import { SEEN_RESULTS, type SeenEntry, type SeenResult, type SeenStats } from "./types";

// Permanent "seen" list for Property Agent Finder only (Upstash hashes under af:kv:pa:seen*):
//   pa:seen         Place ID → { r: shown | no_email | website_error | duplicate, at, n, why, run }
//   pa:seen:email   email → Place ID of the agent shown with it
//   pa:seen:name    website key + agent name → Place ID
//   pa:seen:meta    { backfilledAt }
// Only the Place ID comes from Google (allowed to be stored indefinitely).

const SEEN = "pa:seen";
const BY_EMAIL = "pa:seen:email";
const BY_NAME = "pa:seen:name";
const META = "pa:seen:meta";

export type SeenRecord = SeenEntry & { run?: string };

const parse = (raw: string | undefined): SeenRecord | undefined => {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as SeenRecord;
  } catch {
    return undefined;
  }
};

export async function getSeen(ids: string[]): Promise<Record<string, SeenRecord>> {
  const raw = await getStore().hGetMany(SEEN, [...new Set(ids)]);
  const out: Record<string, SeenRecord> = {};
  for (const [k, v] of Object.entries(raw)) {
    const e = parse(v);
    if (e) out[k] = e;
  }
  return out;
}

export async function markSeen(entries: Record<string, SeenRecord>): Promise<void> {
  const values = Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, JSON.stringify(v)]));
  if (Object.keys(values).length) await getStore().hSetMany(SEEN, values);
}

const norm = (s?: string) =>
  (s ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Dedupe key for "same website + same agent name" (two agents at one brokerage stay different). */
export function nameKey(siteKey: string, agentName?: string): string {
  return `${siteKey.toLowerCase()}|${norm(agentName)}`;
}

/** Place IDs already shown with these emails / website+name keys. */
export async function lookupShown(emails: string[], names: string[]): Promise<{ email: Record<string, string>; name: Record<string, string> }> {
  const store = getStore();
  const [email, name] = await Promise.all([
    emails.length ? store.hGetMany(BY_EMAIL, emails.map((e) => e.toLowerCase())) : Promise.resolve({}),
    names.length ? store.hGetMany(BY_NAME, names) : Promise.resolve({}),
  ]);
  return { email, name };
}

export async function indexShown(placeId: string, email: string, key: string): Promise<void> {
  const store = getStore();
  await Promise.all([store.hSetMany(BY_EMAIL, { [email.toLowerCase()]: placeId }), store.hSetMany(BY_NAME, { [key]: placeId })]);
}

export async function seenStats(): Promise<SeenStats> {
  const store = getStore();
  const keys = await store.hKeys(SEEN);
  const byResult = Object.fromEntries(SEEN_RESULTS.map((r) => [r, 0])) as Record<SeenResult, number>;
  for (let i = 0; i < keys.length; i += 500) {
    const raw = await store.hGetMany(SEEN, keys.slice(i, i + 500));
    for (const v of Object.values(raw)) {
      const e = parse(v);
      if (e && e.r in byResult) byResult[e.r]++;
    }
  }
  return { total: keys.length, byResult };
}

/**
 * Once: add every agent already saved by this tool (earlier version, inside its runs) to the seen list,
 * so none of them is shown again. Safe to call on every new search.
 */
export async function backfillSeen(): Promise<number> {
  const store = getStore();
  const meta = await store.getJson<{ backfilledAt?: number }>(META);
  if (meta?.backfilledAt) return 0;
  const agents = await listLegacyAgents();
  const existing = await getSeen(agents.map((a) => a.placeId));
  const add: Record<string, SeenRecord> = {};
  const emails: Record<string, string> = {};
  for (const a of agents) {
    for (const e of a.emails) emails[e.address.toLowerCase()] = a.placeId;
    if (existing[a.placeId]) continue;
    add[a.placeId] = { r: a.emails.length ? "shown" : "no_email", at: a.foundAt, n: 1, why: "saved before the seen list existed", run: a.runId };
  }
  await markSeen(add);
  if (Object.keys(emails).length) await store.hSetMany(BY_EMAIL, emails);
  await store.setJson(META, { backfilledAt: Date.now(), added: Object.keys(add).length });
  return Object.keys(add).length;
}

/** Remove every no_email entry, so later searches may check those agents again. Saved agents are untouched. */
export async function recheckNoEmail(): Promise<number> {
  const store = getStore();
  const keys = await store.hKeys(SEEN);
  const drop: string[] = [];
  for (let i = 0; i < keys.length; i += 500) {
    const raw = await store.hGetMany(SEEN, keys.slice(i, i + 500));
    for (const [k, v] of Object.entries(raw)) if (parse(v)?.r === "no_email") drop.push(k);
  }
  await store.hDel(SEEN, drop);
  return drop.length;
}

/** Empty the seen list (and its email / name indexes). Saved agents and your fields are not deleted. */
export async function resetSeen(): Promise<number> {
  const store = getStore();
  const n = await store.hLen(SEEN);
  await Promise.all([store.delKey(SEEN), store.delKey(BY_EMAIL), store.delKey(BY_NAME)]);
  return n;
}
