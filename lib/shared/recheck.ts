import "server-only";
// Read-only report: saved records (all three tools) whose emails fail the shared email rules.
// Changes nothing — the owner reviews the list first. MX lookups are free DNS queries (cached per
// domain); no Google, JSearch, Hunter or Snov.io request is made.
import { mapLimit } from "@/lib/crawler/scan";
import { checkMx } from "@/lib/crawler/mx";
import { listJobRuns, getJobRun } from "@/lib/jobs/store";
import { BROKERAGE_EMAIL_DOMAINS } from "@/lib/property/email-check";
import { listLegacyAgents, listSavedAgents } from "@/lib/property/store";
import { getStore } from "@/lib/storage";
import { domainOf, emailRejectReason, type MxLookup } from "./email-rules";

export type RecheckTool = "agencies" | "jobs" | "property";

export interface RecheckRecord {
  tool: RecheckTool;
  /** Place ID (agencies / property) or company id (jobs). */
  id: string;
  runId?: string;
  name: string;
  website?: string;
  email: string;
  /** Which field holds it: "email", "decision-maker", "inbox", "person". */
  field: string;
}

export interface RecheckItem extends RecheckRecord {
  ok: boolean;
  reason?: string;
}

export interface RecheckReport {
  generatedAt: number;
  checked: Record<RecheckTool, { records: number; emails: number; failing: number }>;
  /** Emails that fail, with the reason (max 500). */
  failing: RecheckItem[];
  /** The names you asked about: every email found for them and the verdict, or nothing found. */
  named: { query: string; matches: RecheckItem[] }[];
}

export const NAMED_CHECKS = ["Stefanie Johnson", "Doug Hopkins", "Melissa Bailey", "Limitless Real Estate"];

/** Every saved email, with the record it belongs to. */
export async function collectSavedEmails(): Promise<{ list: RecheckRecord[]; records: Record<RecheckTool, number> }> {
  const list: RecheckRecord[] = [];
  const records: Record<RecheckTool, number> = { agencies: 0, jobs: 0, property: 0 };
  const store = getStore();

  // Agency Finder: places of every listed run (Google place data expires with its run).
  for (const r of await store.listRuns(100)) {
    const places = await store.getPlaces(r.id);
    for (const a of places) {
      records.agencies++;
      const add = (email: string | undefined, field: string) =>
        email && list.push({ tool: "agencies", id: a.placeId, runId: r.id, name: a.name, website: a.website, email: email.toLowerCase(), field });
      for (const e of a.emails) add(e.address, "email");
      add(a.dm?.email, "decision-maker");
      add(a.dm?.genericEmail, "generic email");
    }
  }

  // Job Finder: enriched companies of every listed run.
  for (const s of await listJobRuns()) {
    const run = await getJobRun(s.id);
    for (const c of run?.companies ?? []) {
      records.jobs++;
      const e = c.enrich;
      if (!e) continue;
      const website = e.website ?? c.topJob.employerWebsite;
      const add = (email: string | undefined, field: string) =>
        email && list.push({ tool: "jobs", id: c.id, runId: s.id, name: c.name, website, email: email.toLowerCase(), field });
      add(e.person?.email, "person");
      add(e.inbox, "inbox");
      for (const x of e.emails) if (x !== e.person?.email && x !== e.inbox) add(x, "email");
    }
  }

  // Property Agent Finder: permanent saved agents, then agents of older runs.
  const seenProp = new Set<string>();
  for (const a of await listSavedAgents()) {
    records.property++;
    seenProp.add(a.placeId);
    list.push({ tool: "property", id: a.placeId, runId: a.runId, name: a.agentName ?? a.siteName ?? a.brokerage ?? "", website: a.website, email: a.email.toLowerCase(), field: "email" });
  }
  for (const a of await listLegacyAgents()) {
    if (seenProp.has(a.placeId)) continue;
    seenProp.add(a.placeId);
    records.property++;
    for (const e of a.emails) list.push({ tool: "property", id: a.placeId, name: a.agentName ?? a.name, website: a.website, email: e.address.toLowerCase(), field: `email (${e.source})` });
  }
  return { list, records };
}

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();

/** Check every saved email against the rules (and MX). Read-only. */
export async function buildRecheckReport(deps: { mx?: MxLookup; names?: string[] } = {}): Promise<RecheckReport> {
  const { list, records } = await collectSavedEmails();
  const mx = deps.mx ?? ((d: string) => checkMx(d));
  const items: RecheckItem[] = list.map((r) => {
    const reason = emailRejectReason(r.email, { website: r.website, extraDomains: r.tool === "property" ? BROKERAGE_EMAIL_DOMAINS : undefined });
    return { ...r, ok: !reason, reason };
  });
  // MX only for addresses that passed the other rules (one lookup per domain).
  const domains = [...new Set(items.filter((i) => i.ok).map((i) => domainOf(i.email)))];
  const results = await mapLimit(domains, 10, (d) => mx(d));
  const mxBy = new Map(domains.map((d, i) => [d, results[i]]));
  for (const i of items) {
    if (!i.ok) continue;
    const has = mxBy.get(domainOf(i.email));
    if (has !== true) {
      i.ok = false;
      i.reason = has === false ? `${domainOf(i.email)} has no mail server (MX)` : `could not check ${domainOf(i.email)} (DNS lookup failed)`;
    }
  }

  const checked = { agencies: { records: records.agencies, emails: 0, failing: 0 }, jobs: { records: records.jobs, emails: 0, failing: 0 }, property: { records: records.property, emails: 0, failing: 0 } };
  for (const i of items) {
    checked[i.tool].emails++;
    if (!i.ok) checked[i.tool].failing++;
  }
  const named = (deps.names ?? NAMED_CHECKS).map((query) => {
    const q = norm(query);
    return { query, matches: items.filter((i) => norm(i.name).includes(q) || norm(i.email.split("@")[0]).replace(/ /g, "").includes(q.replace(/ /g, ""))) };
  });
  return { generatedAt: Date.now(), checked, failing: items.filter((i) => !i.ok).slice(0, 500), named };
}
