import "server-only";
import { baseDomain, FREE_MAIL_DOMAINS, hostOf } from "@/lib/crawler/extract";
import { getStore } from "@/lib/storage";
import { emailDomain } from "./quality";
import { AGENCY_DUPLICATE_FLAG, type JobCompany } from "./types";

export interface AgencyIndex {
  domains: Set<string>;
  emails: Set<string>;
  runs: number;
  agencies: number;
}

const siteDomain = (url: string | undefined) => {
  const h = url ? hostOf(url) : null;
  return h ? baseDomain(h) : undefined;
};

let cache: { at: number; idx: AgencyIndex } | null = null;
const CACHE_MS = 5 * 60_000;

/** Domains and emails of every agency saved by Agency Finder (all runs still in Upstash). Cached 5 minutes. */
export async function loadAgencyIndex(fresh = false): Promise<AgencyIndex> {
  if (!fresh && cache && Date.now() - cache.at < CACHE_MS) return cache.idx;
  const idx = await buildIndex();
  cache = { at: Date.now(), idx };
  return idx;
}

async function buildIndex(): Promise<AgencyIndex> {
  const store = getStore();
  const runs = await store.listRuns(500);
  const idx: AgencyIndex = {
    domains: new Set(),
    emails: new Set(),
    runs: runs.length,
    agencies: 0,
  };
  for (const r of runs) {
    const places = await store.getPlaces(r.id).catch(() => []);
    idx.agencies += places.length;
    for (const a of places) {
      const d = siteDomain(a.website);
      if (d) idx.domains.add(d);
      const emails = [...(a.emails ?? []).map((e) => e.address), a.dm?.email, ...(a.people ?? []).map((p) => p.email)].filter((e): e is string => Boolean(e));
      for (const e of emails) {
        const x = e.toLowerCase();
        idx.emails.add(x);
        const ed = emailDomain(x);
        if (ed && !FREE_MAIL_DOMAINS.has(ed)) idx.domains.add(ed);
      }
    }
  }
  return idx;
}

/** Does this company (website, employer website or any email) already appear in agency outreach? */
export function matchesAgency(c: JobCompany, idx: AgencyIndex): boolean {
  const domains = [siteDomain(c.enrich?.website), siteDomain(c.topJob.employerWebsite)].filter((d): d is string => Boolean(d));
  const emails = c.enrich?.emails ?? [];
  if (domains.some((d) => idx.domains.has(d))) return true;
  for (const e of emails) {
    const x = e.toLowerCase();
    if (idx.emails.has(x)) return true;
    const d = emailDomain(x);
    if (d && !FREE_MAIL_DOMAINS.has(d) && idx.domains.has(d)) return true;
  }
  return false;
}

/** Set / clear the "Already in agency outreach" flag on every company. Returns how many are flagged. */
export function flagAgencyDuplicates(companies: JobCompany[], idx: AgencyIndex): number {
  let n = 0;
  for (const c of companies) {
    const others = (c.flags ?? []).filter((f) => f !== AGENCY_DUPLICATE_FLAG);
    if (matchesAgency(c, idx)) {
      c.flags = [...others, AGENCY_DUPLICATE_FLAG];
      n++;
    } else c.flags = others.length ? others : undefined;
  }
  return n;
}
