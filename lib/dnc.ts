import "server-only";
import { baseDomain, hostOf } from "@/lib/crawler/extract";
import { getStore } from "@/lib/storage";

// One shared Do Not Contact list for Agency Finder, Job Finder and Property Agent Finder.
// Stored in Upstash under af:kv:dnc:list. Every new export removes matching rows and reports
// how many it removed.

export type DncKind = "email" | "domain";

export interface DncEntry {
  id: string;
  kind: DncKind;
  /** Lowercase email, or a bare domain such as "acme.com". */
  value: string;
  reason: string;
  addedAt: number;
  source: "manual" | "csv";
}

const KEY = "dnc:list";
export const DNC_MAX = 10_000;

const EMAIL_RE = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[a-z]{2,}$/i;

/** Normalise one value: an email stays an email; a URL or host becomes its registrable domain. */
export function normaliseDnc(input: string): { kind: DncKind; value: string } | null {
  const v = input.trim().toLowerCase().replace(/^mailto:/, "").replace(/^<|>$/g, "");
  if (!v) return null;
  if (v.includes("@")) return EMAIL_RE.test(v) ? { kind: "email", value: v } : null;
  const host = hostOf(v.includes("://") ? v : `https://${v.replace(/^\*\./, "")}`);
  if (!host || !host.includes(".") || /^[\d.]+$/.test(host)) return null;
  return { kind: "domain", value: baseDomain(host) };
}

export interface DncIndex {
  emails: Set<string>;
  domains: Set<string>;
  size: number;
}

export function buildDncIndex(entries: DncEntry[]): DncIndex {
  const emails = new Set<string>();
  const domains = new Set<string>();
  for (const e of entries) (e.kind === "email" ? emails : domains).add(e.value);
  return { emails, domains, size: entries.length };
}

const domainOfEmail = (e: string) => e.split("@")[1]?.toLowerCase() ?? "";

function domainBlocked(d: string, idx: DncIndex): boolean {
  if (!d) return false;
  if (idx.domains.has(d)) return true;
  for (const b of idx.domains) if (d.endsWith(`.${b}`)) return true;
  return false;
}

/** Why a contact is blocked, or null. Emails match exactly or by domain; websites by domain. */
export function dncMatch(idx: DncIndex, c: { emails?: (string | undefined | null)[]; websites?: (string | undefined | null)[] }): string | null {
  if (!idx.size) return null;
  for (const raw of c.emails ?? []) {
    const e = (raw ?? "").trim().toLowerCase();
    if (!e) continue;
    if (idx.emails.has(e)) return `email ${e}`;
    if (domainBlocked(domainOfEmail(e), idx)) return `domain ${domainOfEmail(e)}`;
  }
  for (const w of c.websites ?? []) {
    const h = w ? hostOf(w.includes("://") ? w : `https://${w}`) : null;
    if (h && domainBlocked(baseDomain(h), idx)) return `domain ${baseDomain(h)}`;
  }
  return null;
}

/** Split rows into kept / removed. */
export function applyDnc<T>(rows: T[], idx: DncIndex, contact: (r: T) => { emails?: (string | undefined | null)[]; websites?: (string | undefined | null)[] }) {
  const kept: T[] = [];
  let removed = 0;
  for (const r of rows) {
    if (dncMatch(idx, contact(r))) removed++;
    else kept.push(r);
  }
  return { kept, removed };
}

/** Parse CSV / pasted lines: "value[,reason]". A header row ("email", "domain", "value") is skipped. */
export function parseDncCsv(text: string, defaultReason = "Imported"): { valid: { kind: DncKind; value: string; reason: string }[]; invalid: string[] } {
  const valid: { kind: DncKind; value: string; reason: string }[] = [];
  const invalid: string[] = [];
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  for (const [i, line] of lines.entries()) {
    if (!line.trim()) continue;
    const cells = splitCsvLine(line);
    const first = (cells[0] ?? "").trim();
    if (i === 0 && /^(?:email|domain|value|email or domain|contact)$/i.test(first)) continue;
    const n = normaliseDnc(first);
    if (!n) {
      invalid.push(first.slice(0, 80));
      continue;
    }
    valid.push({ ...n, reason: (cells[1] ?? "").trim().slice(0, 200) || defaultReason });
  }
  return { valid, invalid };
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === "," || ch === ";" || ch === "\t") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

// ─── Store ──────────────────────────────────────────────────────────────────────────────

export async function listDnc(): Promise<DncEntry[]> {
  return (await getStore().getJson<DncEntry[]>(KEY)) ?? [];
}

export async function loadDncIndex(): Promise<DncIndex> {
  return buildDncIndex(await listDnc());
}

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

/** Add entries (existing values keep their original reason and date). Returns how many were new. */
export async function addDnc(items: { kind: DncKind; value: string; reason: string }[], source: DncEntry["source"]): Promise<{ added: number; duplicates: number; total: number }> {
  const store = getStore();
  const list = await listDnc();
  const have = new Set(list.map((e) => `${e.kind}:${e.value}`));
  let added = 0;
  let duplicates = 0;
  const now = Date.now();
  for (const it of items) {
    const k = `${it.kind}:${it.value}`;
    if (have.has(k)) {
      duplicates++;
      continue;
    }
    have.add(k);
    list.unshift({ id: newId(), kind: it.kind, value: it.value, reason: it.reason.slice(0, 200), addedAt: now, source });
    added++;
  }
  if (list.length > DNC_MAX) throw new Error(`The Do Not Contact list is limited to ${DNC_MAX.toLocaleString("en")} entries.`);
  await store.setJson(KEY, list);
  return { added, duplicates, total: list.length };
}

export async function removeDnc(ids: string[]): Promise<number> {
  const set = new Set(ids);
  const list = await listDnc();
  const next = list.filter((e) => !set.has(e.id));
  await getStore().setJson(KEY, next);
  return list.length - next.length;
}
