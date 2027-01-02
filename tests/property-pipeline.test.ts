import { describe, expect, it } from "vitest";
import { buildDncIndex } from "@/lib/dnc";
import { createPropertyRun, estimatePropertySearch, stepPropertyRun } from "@/lib/property/pipeline";
import { getAgentRows } from "@/lib/property/rows";
import { patchUserFields } from "@/lib/property/store";

// No GOOGLE_PLACES_API_KEY in tests → demo mode: sample agents, no requests, no website fetches.
describe("property pipeline (demo)", () => {
  it("needs confirmation, keeps only agents with email, and never repeats them", async () => {
    await expect(createPropertyRun({ cities: ["Mesa"], terms: ["realtor"], limit: 5, confirmed: false })).rejects.toThrow(/Confirm/);
    const est = await estimatePropertySearch({});
    expect(est).toMatchObject({ demo: true, blocked: false });
    expect(est.budget.max).toBe(10);

    let run = await createPropertyRun({ cities: ["Mesa"], terms: ["realtor"], limit: 5, confirmed: true });
    for (let i = 0; i < 20 && run.status === "running"; i++) run = await stepPropertyRun(run.id);
    expect(run.status).toBe("done");
    expect(run.requestsUsed).toBe(0);
    expect(run.newIds.length).toBe(4); // 7 demo agents: 4 with email, 1 no email, 1 no website, 1 error
    expect(run.counters).toMatchObject({ checked: 7, newWithEmail: 4, noEmail: 1, noWebsite: 1, websiteErrors: 1 });
    const rows = await getAgentRows(buildDncIndex([]), { runId: run.id });
    expect(rows).toHaveLength(4);
    expect(rows.every((r) => r.email && r.scoreLines.length === 5)).toBe(true);

    let again = await createPropertyRun({ cities: ["Mesa"], terms: ["realtor"], limit: 5, confirmed: true });
    for (let i = 0; i < 20 && again.status === "running"; i++) again = await stepPropertyRun(again.id);
    expect(again.newIds.some((id) => run.newIds.includes(id))).toBe(false);
    expect(again.counters.alreadySeen).toBeGreaterThanOrEqual(6);
  });

  it("keeps your fields and marks Do Not Contact matches", async () => {
    const [a] = await getAgentRows(buildDncIndex([]));
    await patchUserFields([a.placeId], { status: "Ready", notes: "call Tue", licenceChecked: true });
    const dom = a.email.split("@")[1];
    const rows = await getAgentRows(buildDncIndex([{ id: "x", kind: "domain", value: dom, reason: "", addedAt: 0, source: "manual" }]));
    const r = rows.find((x) => x.placeId === a.placeId)!;
    expect(r).toMatchObject({ status: "Ready", notes: "call Tue", licenceChecked: true, listingSeen: false, doNotContact: true });
  });
});
