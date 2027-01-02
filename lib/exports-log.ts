import "server-only";
import { getStore } from "@/lib/storage";

// Every export (all three tools) is logged so the Dashboard and the Exports page can list them.
// Links regenerate the file from the stored run, so nothing large is stored here.

export type ExportTool = "agencies" | "jobs" | "property";

export interface ExportEntry {
  id: string;
  tool: ExportTool;
  fileName: string;
  /** Same-origin download link that rebuilds the file. */
  url: string;
  runId: string;
  rows: number;
  /** Rows removed by the Do Not Contact list (exports made before it existed have none). */
  dncRemoved?: number;
  at: number;
}

const KEY = "exports:recent";
const MAX = 30;

export async function recordExport(e: Omit<ExportEntry, "id" | "at">): Promise<void> {
  try {
    const store = getStore();
    const list = (await store.getJson<ExportEntry[]>(KEY)) ?? [];
    const entry: ExportEntry = { ...e, id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, at: Date.now() };
    // One entry per file: re-downloading the same file moves it to the top.
    const next = [entry, ...list.filter((x) => x.url !== e.url)].slice(0, MAX);
    await store.setJson(KEY, next);
  } catch (err) {
    console.error("[exports] could not record export", err); // never block a download
  }
}

export async function listExports(limit = MAX): Promise<ExportEntry[]> {
  return ((await getStore().getJson<ExportEntry[]>(KEY)) ?? []).slice(0, limit);
}

/** YYYY-MM-DD in Malaysia time. */
export function myDate(d = new Date()): string {
  return new Date(d.getTime() + 8 * 3600_000).toISOString().slice(0, 10);
}

/** YYYY-MM-DD in Arizona time (America/Phoenix, UTC−7 all year) for Property Agent Finder files. */
export function azDate(d = new Date()): string {
  return new Date(d.getTime() - 7 * 3600_000).toISOString().slice(0, 10);
}
