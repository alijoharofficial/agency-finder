import "server-only";
import { config } from "@/lib/config";
import { getStore } from "@/lib/storage";
import {
  DEFAULT_PROPERTY_SETTINGS,
  DEFAULT_USER_FIELDS,
  PROPERTY_STATUSES,
  propertyRunSummary,
  type AgentUserFields,
  type PropertyAgent,
  type SavedAgent,
  type PropertyRun,
  type PropertyRunSummary,
  type PropertySettings,
} from "./types";

// Upstash keys (all new, under af:kv:pa:*):
//   pa:runs          run index (summaries, newest first)
//   pa:run:<id>      one run with its agents — Google Places content, kept PLACES_DATA_TTL_DAYS (30)
//   pa:user          your own fields per place id (status, licence checked, listing seen, notes) — kept
//   pa:settings      cities, terms, large-brokerage list, request limits
//   pa:agents        agents with a checked email — Place ID + what the agent's own website published (kept)
//   pa:seen*         the seen list (see seen.ts)

const INDEX = "pa:runs";
const RUN = (id: string) => `pa:run:${id}`;
const USER = "pa:user";
const SETTINGS = "pa:settings";
const AGENTS = "pa:agents";
const MAX_RUNS = 100;

const ttl = () => Math.max(1, config.placesDataTtlDays) * 86400;

export async function getPropertyRun(id: string): Promise<PropertyRun | null> {
  return getStore().getJson<PropertyRun>(RUN(id));
}

export async function savePropertyRun(run: PropertyRun): Promise<void> {
  const store = getStore();
  run.updatedAt = Date.now();
  await store.setJson(RUN(run.id), run, ttl());
  const list = (await store.getJson<PropertyRunSummary[]>(INDEX)) ?? [];
  const next = [propertyRunSummary(run), ...list.filter((r) => r.id !== run.id)].sort((a, b) => b.createdAt - a.createdAt).slice(0, MAX_RUNS);
  await store.setJson(INDEX, next);
}

/** Run summaries whose data has not expired yet. */
export async function listPropertyRuns(): Promise<PropertyRunSummary[]> {
  const list = (await getStore().getJson<PropertyRunSummary[]>(INDEX)) ?? [];
  const cutoff = Date.now() - ttl() * 1000;
  return list.filter((r) => r.createdAt > cutoff);
}

/**
 * Agents saved by the earlier version of this tool (inside their runs, expiring after 30 days),
 * newest run first; an agent found twice keeps its newest copy.
 */
export async function listLegacyAgents(): Promise<PropertyAgent[]> {
  const runs = await listPropertyRuns();
  const full = await Promise.all(runs.map((r) => getPropertyRun(r.id)));
  const seen = new Set<string>();
  const out: PropertyAgent[] = [];
  for (const run of full) {
    if (!run || run.version === 2 || !run.agents) continue;
    for (const a of run.agents) {
      if (seen.has(a.placeId)) continue;
      seen.add(a.placeId);
      out.push(a);
    }
  }
  return out;
}

export async function getUserFields(): Promise<Record<string, AgentUserFields>> {
  return (await getStore().getJson<Record<string, AgentUserFields>>(USER)) ?? {};
}

export function userFieldsFor(all: Record<string, AgentUserFields>, placeId: string): AgentUserFields {
  return { ...DEFAULT_USER_FIELDS, ...(all[placeId] ?? {}) };
}

export type UserPatch = Partial<Pick<AgentUserFields, "status" | "licenceChecked" | "listingSeen" | "notes">>;

export async function patchUserFields(ids: string[], patch: UserPatch): Promise<Record<string, AgentUserFields>> {
  const store = getStore();
  const lock = "pa:user";
  for (let i = 0; i < 20 && !(await store.acquireLock(lock, 10)); i++) await new Promise((r) => setTimeout(r, 150));
  try {
    const all = await getUserFields();
    const now = Date.now();
    for (const id of ids) {
      const cur = userFieldsFor(all, id);
      const next: AgentUserFields = { ...cur, updatedAt: now };
      if (patch.status && (PROPERTY_STATUSES as readonly string[]).includes(patch.status)) next.status = patch.status;
      if (typeof patch.licenceChecked === "boolean") next.licenceChecked = patch.licenceChecked;
      if (typeof patch.listingSeen === "boolean") next.listingSeen = patch.listingSeen;
      if (typeof patch.notes === "string") next.notes = patch.notes.slice(0, 2000);
      all[id] = next;
    }
    await store.setJson(USER, all);
    return all;
  } finally {
    await store.releaseLock(lock);
  }
}

export async function getPropertySettings(): Promise<PropertySettings> {
  const saved = await getStore().getJson<Partial<PropertySettings>>(SETTINGS);
  const s = { ...DEFAULT_PROPERTY_SETTINGS, ...(saved ?? {}) };
  const n = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : d);
  return { ...s, maxRequestsPerRun: n(s.maxRequestsPerRun, 10), dailyRequestLimit: n(s.dailyRequestLimit, 30) };
}

export async function savePropertySettings(s: PropertySettings): Promise<void> {
  await getStore().setJson(SETTINGS, s);
}

// ─── Saved agents (permanent) ────────────────────────────────────────────────────────────

export async function saveAgent(a: SavedAgent): Promise<void> {
  await getStore().hSetMany(AGENTS, { [a.placeId]: JSON.stringify(a) });
}

export async function getSavedAgents(ids: string[]): Promise<SavedAgent[]> {
  const raw = await getStore().hGetMany(AGENTS, ids);
  return ids.map((id) => raw[id]).filter(Boolean).map((v) => JSON.parse(v) as SavedAgent);
}

export async function listSavedAgents(): Promise<SavedAgent[]> {
  const keys = await getStore().hKeys(AGENTS);
  const out: SavedAgent[] = [];
  for (let i = 0; i < keys.length; i += 500) out.push(...(await getSavedAgents(keys.slice(i, i + 500))));
  return out.sort((a, b) => b.foundAt - a.foundAt);
}

export async function countSavedAgents(): Promise<number> {
  return getStore().hLen(AGENTS);
}
