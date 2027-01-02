import { beforeEach, describe, expect, it } from "vitest";
import { addDnc, applyDnc, buildDncIndex, dncMatch, listDnc, normaliseDnc, parseDncCsv } from "@/lib/dnc";
import { googleUsage, refundGoogle, reserveGoogle, saveLimits, startable, usageLevel, GoogleCapError } from "@/lib/limits";
import { classifyPlacesError, explainPlacesError } from "@/lib/places/errors";
import { getStore } from "@/lib/storage";
import { currentMonthKey } from "@/lib/config";

describe("Do Not Contact", () => {
  it("normalises emails, domains and URLs", () => {
    expect(normaliseDnc(" Jane@Example.com ")).toEqual({ kind: "email", value: "jane@example.com" });
    expect(normaliseDnc("https://www.Example-Realty.com/contact")).toEqual({ kind: "domain", value: "example-realty.com" });
    expect(normaliseDnc("not an email@")).toBeNull();
  });
  it("matches exact emails, domains and subdomains", () => {
    const idx = buildDncIndex([
      { id: "1", kind: "email", value: "jane@a.com", reason: "", addedAt: 0, source: "manual" },
      { id: "2", kind: "domain", value: "b.com", reason: "", addedAt: 0, source: "manual" },
    ]);
    expect(dncMatch(idx, { emails: ["JANE@a.com"] })).toBeTruthy();
    expect(dncMatch(idx, { emails: ["bob@a.com"] })).toBeNull();
    expect(dncMatch(idx, { emails: ["x@mail.b.com"] })).toBeTruthy();
    expect(dncMatch(idx, { websites: ["https://team.b.com/"] })).toBeTruthy();
    const r = applyDnc([{ e: "jane@a.com" }, { e: "ok@c.com" }], idx, (x) => ({ emails: [x.e] }));
    expect(r).toMatchObject({ removed: 1 });
    expect(r.kept).toHaveLength(1);
  });
  it("parses CSV with a header, quotes and reasons", () => {
    const { valid, invalid } = parseDncCsv('email,reason\n"jane@a.com","Asked"\nb.com\nnot-valid\n', "Imported");
    expect(valid).toEqual([
      { kind: "email", value: "jane@a.com", reason: "Asked" },
      { kind: "domain", value: "b.com", reason: "Imported" },
    ]);
    expect(invalid).toEqual(["not-valid"]);
  });
  it("adds without duplicates", async () => {
    const before = (await listDnc()).length;
    const r1 = await addDnc([{ kind: "email", value: "dup@x.com", reason: "t" }], "manual");
    const r2 = await addDnc([{ kind: "email", value: "dup@x.com", reason: "t" }], "manual");
    expect(r1.added).toBe(1);
    expect(r2).toMatchObject({ added: 0, duplicates: 1, total: before + 1 });
  });
});

describe("limits", () => {
  beforeEach(async () => {
    await saveLimits({ google: 20 });
  });
  it("warns at 80 % and blocks new searches at 95 %", () => {
    expect(usageLevel(79, 100)).toBe("ok");
    expect(usageLevel(80, 100)).toBe("warn");
    expect(usageLevel(95, 100)).toBe("block");
    expect(startable(0, 100)).toBe(100);
    expect(startable(94, 100)).toBe(6);
    expect(startable(95, 100)).toBe(0);
    expect(startable(6, 7)).toBe(1); // 86 % — still allowed
    expect(startable(0, 0)).toBe(0);
  });
  it("counts Google requests per tool and type, refunds failures, and stops at the limit", async () => {
    const store = getStore();
    const month = currentMonthKey();
    const start = await store.getUsage(month);
    await saveLimits({ google: start + 2 });
    await reserveGoogle("property", "search");
    await reserveGoogle("jobs", "search");
    await expect(reserveGoogle("agencies", "search")).rejects.toBeInstanceOf(GoogleCapError);
    await refundGoogle("jobs", "search");
    const u = await googleUsage();
    expect(u.used).toBe(start + 1);
    expect(u.breakdown.find((b) => b.tool === "property")?.used).toBe(1);
    expect(u.breakdown.find((b) => b.tool === "jobs")).toBeUndefined();
  });
});

describe("Google error messages", () => {
  it("tells each failure apart", () => {
    expect(classifyPlacesError(403, { error: { status: "PERMISSION_DENIED", message: "This API method requires billing to be enabled.", details: [{ reason: "BILLING_DISABLED" }] } })).toBe("billing");
    expect(classifyPlacesError(400, { error: { status: "INVALID_ARGUMENT", message: "API key not valid.", details: [{ reason: "API_KEY_INVALID" }] } })).toBe("invalid_key");
    expect(classifyPlacesError(429)).toBe("quota");
    expect(classifyPlacesError(0)).toBe("network");
    expect(classifyPlacesError(403, { error: { message: "Places API (New) has not been used in project 123 before or it is disabled." } })).toBe("api_disabled");
  });
  it("gives a next step", () => {
    const i = explainPlacesError({ kind: "billing", message: "" });
    expect(i.title).toMatch(/billing/i);
    expect(i.fix.length).toBeGreaterThan(10);
  });
});
