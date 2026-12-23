import "server-only";
import { checkMx } from "@/lib/crawler/mx";
import { classifyEmail, sortEmails } from "@/lib/crawler/extract";
import { mapLimit, scanWebsite } from "@/lib/crawler/scan";
import { demoMx, demoScan } from "@/lib/places/demo";
import type { Agency, Run } from "@/lib/types";

export function log(run: Run, msg: string, level: "info" | "warn" | "error" = "info") {
  run.log.push({ at: Date.now(), msg, level });
  if (run.log.length > 80) run.log.splice(0, run.log.length - 80);
}

/** Scan one agency's website (fictional data in demo mode). Never throws. */
export async function scanAgency(run: Run, p: Agency): Promise<Agency> {
  if (!p.website) return { ...p, scan: "skipped", scanNote: "No website" };
  if (run.demo) {
    await new Promise((r) => setTimeout(r, 150 + Math.random() * 250));
    const d = demoScan(p.placeId);
    const emails = sortEmails(d.emails.map((e) => ({ ...e, type: classifyEmail(e.address, p.website) })));
    return { ...p, emails, socials: { ...p.socials, ...d.socials }, people: d.people, site: d.site, scan: "done", scanNote: d.site.reason };
  }
  try {
    const r = await scanWebsite(p.website);
    return { ...p, emails: r.emails, socials: { ...p.socials, ...r.socials }, people: r.people, site: r.site, scan: r.state, scanNote: r.note };
  } catch (err) {
    console.error(`[scan] ${p.website} crashed`, err);
    return { ...p, scan: "failed", scanNote: `scan error: ${(err as Error).message}`.slice(0, 120) };
  }
}

/** MX-check every new email domain in these places (cached per run) and stamp the results. */
export async function applyMx(run: Run, places: Agency[]) {
  const domains = new Set<string>();
  for (const p of places)
    for (const e of p.emails) {
      const d = e.address.split("@")[1];
      if (d && !(d in run.mx)) domains.add(d);
    }
  const list = [...domains];
  const results = await mapLimit(list, 10, async (d) => (run.demo ? demoMx(d) : await checkMx(d)));
  list.forEach((d, i) => (run.mx[d] = results[i]));
  for (const p of places) p.emails = p.emails.map((e) => ({ ...e, mxValid: run.mx[e.address.split("@")[1]] ?? null }));
}
