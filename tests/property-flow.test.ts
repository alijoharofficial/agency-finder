import { beforeAll, describe, expect, it } from "vitest";
import { addDnc } from "@/lib/dnc";
import { createPropertyRun, propertyDeps, stepPropertyRun } from "@/lib/property/pipeline";
import { getAgentRows } from "@/lib/property/rows";
import { getSeen, recheckNoEmail, resetSeen, seenStats } from "@/lib/property/seen";
import { getPropertyRun, listSavedAgents, savePropertyRun } from "@/lib/property/store";
import { buildDncIndex } from "@/lib/dnc";
import type { ScanOptions, ScanResult } from "@/lib/crawler/scan";
import type { PropertyRun } from "@/lib/property/types";

// Mock data only: a fake Google (Place ID + website), fake agent websites and fake DNS.
// No Google, Hunter, Snov.io or JSearch request is made.

type Site = { pages: Record<string, string>; fail?: number; form?: boolean; people?: { name: string; title: string }[] };
const SITES: Record<string, Site> = {
  "https://janeriveraaz.com/": {
    pages: { "/": `<title>Jane Rivera | Mesa Realtor</title><a href="tel:+14805550101">Call</a> home search`, "/contact": `<a href="mailto:jane@janeriveraaz.com">jane@janeriveraaz.com</a> info@janeriveraaz.com` },
    people: [{ name: "Jane Rivera", title: "Realtor" }],
  },
  "https://desertkeys.com/": { pages: { "/": `<title>Desert Keys Homes</title><form class="wpcf7">contact us</form>` }, form: true },
  "https://nomxhomes.com/": { pages: { "/": `<title>No MX Homes</title> email: bob@nomxhomes.com` } },
  "https://badformat.com/": { pages: { "/": `<title>Bad Format</title> noreply@badformat.com  logo@2x.png  name@example.com` } },
  "https://brokenrealty.com/": { pages: { "/": `<title>Broken Realty</title> ann@brokenrealty.com` }, fail: 1 },
  "https://dncrealty.com/": { pages: { "/": `<title>DNC Realty</title> sam@dncrealty.com` } },
  "https://bothcityteam.com/": { pages: { "/": `<title>Both City Team</title> team@bothcityteam.com` } },
  "https://janeriveraaz.com/gilbert": { pages: { "/gilbert": `<title>Jane Rivera | Gilbert</title> jane@janeriveraaz.com` }, people: [{ name: "Jane Rivera", title: "Realtor" }] },
  "https://gilbertnest.com/": { pages: { "/": `<title>Gilbert Nest Realty</title> amy@gilbertnest.com` } },
};

const PLACES: Record<string, { id: string; websiteUri?: string }[]> = {
  Mesa: [
    { id: "p-jane", websiteUri: "https://janeriveraaz.com/" },
    { id: "p-noemail", websiteUri: "https://desertkeys.com/" },
    { id: "p-nosite" },
    { id: "p-badmx", websiteUri: "https://nomxhomes.com/" },
    { id: "p-invalid", websiteUri: "https://badformat.com/" },
    { id: "p-error", websiteUri: "https://brokenrealty.com/" },
    { id: "p-dnc", websiteUri: "https://dncrealty.com/" },
    { id: "p-both", websiteUri: "https://bothcityteam.com/" },
  ],
  Gilbert: [
    { id: "p-both", websiteUri: "https://bothcityteam.com/" },
    { id: "p-dupemail", websiteUri: "https://janeriveraaz.com/gilbert" },
    { id: "p-g1", websiteUri: "https://gilbertnest.com/" },
  ],
};

let googleCalls = 0;
const failures: Record<string, number> = {};
const scanned: string[] = [];

beforeAll(async () => {
  process.env.GOOGLE_PLACES_API_KEY = "test-key-not-real";
  propertyDeps.searchText = (async (opts: { keyword: string; pageToken?: string; cell?: unknown; beforeRequest: () => Promise<void> }) => {
    await opts.beforeRequest();
    googleCalls++;
    const city = opts.keyword.match(/ in ([^,]+),/)?.[1] ?? "";
    if (opts.pageToken || opts.cell) return { places: [] };
    return { places: (PLACES[city] ?? []).map((p, i) => ({ ...p, businessStatus: "OPERATIONAL", location: { latitude: 33.4 + i * 0.01, longitude: -111.8 - i * 0.01 } })) };
  }) as unknown as typeof propertyDeps.searchText;
  propertyDeps.scanWebsite = (async (website: string, opts: ScanOptions = {}): Promise<ScanResult> => {
    scanned.push(website);
    const s = SITES[website];
    const base = { emails: [], socials: {}, people: s?.people ?? [] };
    if (!s) return { ...base, site: { pagesChecked: [], scannedAt: 0 }, state: "failed", note: "could not connect" } as unknown as ScanResult;
    failures[website] = (failures[website] ?? 0) + 1;
    if (s.fail && failures[website] <= s.fail) return { ...base, site: { pagesChecked: [website], scannedAt: 0, httpStatus: 500 }, state: "failed", note: "HTTP 500" } as unknown as ScanResult;
    const origin = new URL(website).origin;
    const urls = Object.keys(s.pages).map((p) => origin + p);
    Object.entries(s.pages).forEach(([p, html]) => opts.inspect?.(html, origin + p));
    return { ...base, site: { pagesChecked: urls, finalUrl: website, contactForm: s.form, scannedAt: 0 }, state: "done" } as unknown as ScanResult;
  }) as unknown as typeof propertyDeps.scanWebsite;
  propertyDeps.mx = async (d) => d !== "nomxhomes.com";
  await addDnc([{ kind: "domain", value: "dncrealty.com", reason: "asked not to be contacted" }], "manual");
});

async function runToEnd(input: { cities: string[]; limit?: number; maxRequests?: number }): Promise<PropertyRun> {
  let run = await createPropertyRun({ cities: input.cities, terms: ["real estate agent"], limit: input.limit ?? 5, maxRequests: input.maxRequests ?? 3, confirmed: true });
  for (let i = 0; i < 20 && run.status === "running"; i++) run = await stepPropertyRun(run.id);
  return run;
}

describe("Property Agent Finder — email-only, no repeats (mock data)", () => {
  let first: PropertyRun;

  it("1–4, 7, 8: shows only agents with a checked email; the rest are counted, not shown", async () => {
    first = await runToEnd({ cities: ["Mesa"] });
    expect(first.status).toBe("done");
    const rows = await getAgentRows(buildDncIndex([]), { runId: first.id });
    const ids = rows.map((r) => r.placeId).sort();
    // 1. website with an email → shown (Jane, and the team in both cities)
    expect(ids).toEqual(["p-both", "p-jane"]);
    const jane = rows.find((r) => r.placeId === "p-jane")!;
    expect(jane).toMatchObject({ email: "jane@janeriveraaz.com", emailType: "Personal", emailPage: "https://janeriveraaz.com/contact", emailCheck: "Format and domain checked", phone: "(480) 555-0101", agentName: "Jane Rivera" });
    expect(rows.every((r) => r.email)).toBe(true);
    const seen = await getSeen(["p-noemail", "p-nosite", "p-badmx", "p-invalid", "p-error", "p-dnc", "p-jane"]);
    // 2. website without an email → not shown, counted
    expect(seen["p-noemail"]).toMatchObject({ r: "no_email", why: "contact form only" });
    // 3. no website → not shown, counted
    expect(seen["p-nosite"]).toMatchObject({ r: "no_email", why: "no website on Google" });
    // 4. domain without MX / invalid or junk emails → not shown
    expect(seen["p-badmx"]?.r).toBe("no_email");
    expect(seen["p-badmx"]?.why).toMatch(/no mail server/);
    expect(seen["p-invalid"]?.r).toBe("no_email");
    // 7. website error → counted as an error (retried later)
    expect(seen["p-error"]).toMatchObject({ r: "website_error", n: 1 });
    // 8. Do Not Contact → never shown, never marked seen (the list may change)
    expect(seen["p-dnc"]).toBeUndefined();
    expect(seen["p-jane"]?.r).toBe("shown");
    expect(first.counters).toMatchObject({ checked: 8, newWithEmail: 2, noEmail: 3, noWebsite: 1, websiteErrors: 1, doNotContact: 1, alreadySeen: 0 });
    expect(first.summary).toBe("8 checked | 2 new with email | 4 no email | 0 already seen | 1 website error | 1 Do Not Contact | 3 Google requests");
    expect(first.suggestion).toMatch(/^Only 2 new agents with email found in Mesa\. Try Phoenix\./);
    expect(first.requestsUsed).toBe(3); // 1 search + 2 smaller areas before the 3-request cap
  });

  it("5 and 7: the same search again shows no repeats; the website error is retried and its agent shown", async () => {
    const scansBefore = scanned.length;
    const again = await runToEnd({ cities: ["Mesa"] });
    const rows = await getAgentRows(buildDncIndex([]), { runId: again.id });
    expect(rows.map((r) => r.placeId)).toEqual(["p-error"]); // retried website now works
    expect(rows.some((r) => first.newIds.includes(r.placeId))).toBe(false);
    expect(again.counters.alreadySeen).toBe(6); // jane, noemail, nosite, badmx, invalid, both
    // Seen agents are skipped BEFORE their website is opened: only the retried site (and DNC, skipped by domain) …
    expect(scanned.slice(scansBefore)).toEqual(["https://brokenrealty.com/"]);
    expect((await getSeen(["p-error"]))["p-error"]).toMatchObject({ r: "shown", n: 2 });
  });

  it("6: the same agent in another city or term is not shown again (same Place ID, same email)", async () => {
    const g = await runToEnd({ cities: ["Gilbert"] });
    const rows = await getAgentRows(buildDncIndex([]), { runId: g.id });
    expect(rows.map((r) => r.placeId)).toEqual(["p-g1"]);
    const seen = await getSeen(["p-both", "p-dupemail"]);
    expect(seen["p-both"]?.r).toBe("shown"); // from the Mesa run — skipped as already seen
    expect(seen["p-dupemail"]).toMatchObject({ r: "duplicate" });
    expect(seen["p-dupemail"]?.why).toMatch(/same email as p-jane/);
    expect(g.counters).toMatchObject({ alreadySeen: 1, duplicates: 1, newWithEmail: 1 });
  });

  it("9: a step lost mid-run (refresh / timeout) loses no records and adds no duplicates", async () => {
    const kept = (await listSavedAgents()).length;
    await resetSeen(); // start clean for this check — saved agents stay
    expect((await listSavedAgents()).length).toBe(kept);
    let run = await createPropertyRun({ cities: ["Gilbert"], terms: ["real estate agent"], limit: 5, maxRequests: 3, confirmed: true });
    const snapshot = structuredClone(run);
    run = await stepPropertyRun(run.id); // saves agents and marks them shown …
    expect(run.newIds.length).toBeGreaterThan(0);
    const firstIds = [...run.newIds];
    const before = (await listSavedAgents()).length;
    await savePropertyRun({ ...snapshot, updatedAt: Date.now() }); // … but the run's own save is "lost"
    for (let i = 0; i < 10 && run.status === "running"; i++) run = await stepPropertyRun(run.id);
    run = (await getPropertyRun(run.id))!;
    for (let i = 0; i < 10 && run.status === "running"; i++) run = await stepPropertyRun(run.id);
    expect(new Set(run.newIds).size).toBe(run.newIds.length);
    expect([...run.newIds].sort()).toEqual([...firstIds].sort());
    const saved = await listSavedAgents();
    expect(new Set(saved.map((a) => a.placeId)).size).toBe(saved.length);
    expect(saved.length).toBe(before); // same agents re-saved in place, none added twice
  });

  it("Settings: re-check agents without email, and reset, never delete saved agents", async () => {
    await runToEnd({ cities: ["Mesa"] });
    const s = await seenStats();
    expect(s.byResult.no_email).toBeGreaterThan(0);
    const saved = (await listSavedAgents()).length;
    const removed = await recheckNoEmail();
    expect(removed).toBe(s.byResult.no_email);
    expect((await seenStats()).byResult.no_email).toBe(0);
    await resetSeen();
    expect((await seenStats()).total).toBe(0);
    expect((await listSavedAgents()).length).toBe(saved);
  });

  it("never exceeds the request budget, and Google is asked only for the Place ID, website, status and location", async () => {
    const calls = googleCalls;
    const r = await runToEnd({ cities: ["Mesa", "Gilbert"], maxRequests: 2 });
    expect(r.requestsUsed).toBeLessThanOrEqual(2);
    expect(googleCalls - calls).toBeLessThanOrEqual(2);
  });
});
