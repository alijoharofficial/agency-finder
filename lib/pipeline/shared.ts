import "server-only";
import { checkMx } from "@/lib/crawler/mx";
import { classifyEmail, sortEmails } from "@/lib/crawler/extract";
import { scanWebsite } from "@/lib/crawler/scan";
import { keepValidEmails } from "@/lib/shared/email-rules";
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

/**
 * Apply the shared email rules to these places (own domain or personal mailbox, no role / builder /
 * tracker address, MX records — cached per run). Only valid emails stay in `emails`; the others move
 * to `rejectedEmails` with the reason, so a rejected address never hides a valid one.
 */
export async function applyMx(run: Run, places: Agency[]) {
  const cache = new Map<string, boolean | null>(Object.entries(run.mx));
  const mx = async (d: string) => (run.demo ? demoMx(d) : await checkMx(d));
  for (const p of places) {
    if (!p.emails.length) continue;
    const { valid, rejected } = await keepValidEmails(
      p.emails.map((e) => e.address),
      { website: p.website },
      mx,
      cache,
    );
    const byAddress = new Map(p.emails.map((e) => [e.address.toLowerCase(), e]));
    p.emails = valid.map((address) => ({ ...(byAddress.get(address) ?? { address, type: classifyEmail(address, p.website) }), address, mxValid: true }));
    p.rejectedEmails = rejected.length ? rejected.slice(0, 10) : undefined;
  }
  for (const [d, v] of cache) run.mx[d] = v;
}
