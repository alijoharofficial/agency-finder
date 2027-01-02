import { describe, expect, it } from "vitest";
import { createPropertyRun, estimatePropertySearch, stepPropertyRun } from "@/lib/property/pipeline";
import { getAgentRows } from "@/lib/property/rows";
import { listAgents, patchUserFields } from "@/lib/property/store";
import { buildDncIndex } from "@/lib/dnc";

// No GOOGLE_PLACES_API_KEY in tests → demo mode: sample agents, no requests, no website fetches.
describe("property pipeline (demo)", () => {
  it("needs confirmation, then searches, checks websites and dedupes", async () => {
    await expect(createPropertyRun({ cities: ["Mesa"], terms: ["realtor"], limit: 5, confirmed: false })).rejects.toThrow(/Confirm/);
    const est = await estimatePropertySearch({ cities: ["Mesa", "Gilbert"], terms: ["realtor"], limit: 5 });
    expect(est).toMatchObject({ demo: true, requests: 2, blocked: false });

    let run = await createPropertyRun({ cities: ["Mesa", "Gilbert"], terms: ["realtor"], limit: 5, confirmed: true });
    for (let i = 0; i < 20 && run.status === "running"; i++) run = await stepPropertyRun(run.id);
    expect(run.status).toBe("done");
    expect(run.requestsUsed).toBe(0);
    expect(run.agents.length).toBeGreaterThan(0);
    expect(run.agents.length).toBeLessThanOrEqual(5);
    expect(new Set(run.agents.map((a) => a.placeId)).size).toBe(run.agents.length);
    expect(run.agents.every((a) => a.site.scanned && a.scoreLines.length === 5)).toBe(true);
    expect(run.agents.some((a) => a.review)).toBe(true); // the demo brokerage office

    // Same search again: agents already saved are skipped as duplicates (only unseen ones are added).
    const before = (await listAgents()).length;
    const firstIds = new Set(run.agents.map((a) => a.placeId));
    let again = await createPropertyRun({ cities: ["Mesa", "Gilbert"], terms: ["realtor"], limit: 5, confirmed: true });
    for (let i = 0; i < 20 && again.status === "running"; i++) again = await stepPropertyRun(again.id);
    expect(again.agents.some((a) => firstIds.has(a.placeId))).toBe(false);
    expect(again.duplicates).toBeGreaterThan(0);
    expect((await listAgents()).length).toBe(before + again.agents.length);
  });

  it("keeps your fields and marks Do Not Contact matches", async () => {
    const [a] = await listAgents();
    await patchUserFields([a.placeId], { status: "Ready", notes: "call Tue", licenceChecked: true });
    const dom = a.emails[0]?.address.split("@")[1] ?? "none.example";
    const rows = await getAgentRows(buildDncIndex([{ id: "x", kind: "domain", value: dom, reason: "", addedAt: 0, source: "manual" }]));
    const r = rows.find((x) => x.placeId === a.placeId)!;
    expect(r).toMatchObject({ status: "Ready", notes: "call Tue", licenceChecked: true, listingSeen: false });
    expect(r.doNotContact).toBe(Boolean(a.emails.length));
  });
});
