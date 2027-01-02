import { describe, expect, it } from "vitest";
import { extractEmails } from "@/lib/crawler/extract";
import { applyMx } from "@/lib/pipeline/shared";
import { emailRejectReason, isOwnDomain, keepValidEmails } from "@/lib/shared/email-rules";
import { buildRecheckReport } from "@/lib/shared/recheck";
import { saveJobRun } from "@/lib/jobs/store";
import { saveAgent } from "@/lib/property/store";
import { getStore } from "@/lib/storage";
import type { Agency, Run } from "@/lib/types";
import type { JobRun } from "@/lib/jobs/types";
import type { SavedAgent } from "@/lib/property/types";

// Mock data only. No network: MX answers come from a fake lookup.
const mx = async (d: string) => !/nomx/.test(d);

describe("shared email rules", () => {
  const site = { website: "https://www.brightpixel.com.my/" };

  it("accepts the company's own domain (also with another country ending) and personal mailboxes", () => {
    expect(emailRejectReason("hello@brightpixel.com.my", site)).toBeUndefined();
    expect(emailRejectReason("sales@brightpixel.com", site)).toBeUndefined();
    for (const e of ["amy@gmail.com", "amy@yahoo.com.my", "amy@outlook.com", "amy@hotmail.my", "amy@icloud.com", "amy@aol.com"]) expect(emailRejectReason(e, site)).toBeUndefined();
    expect(isOwnDomain("x@pixel.com", "https://brightpixel.com.my")).toBe(false);
  });

  it("accepts a brokerage domain only where the tool allows it", () => {
    expect(emailRejectReason("jane@kw.com", { website: "janeaz.com", extraDomains: ["kw.com"] })).toBeUndefined();
    expect(emailRejectReason("jane@kw.com", { website: "janeaz.com" })).toMatch(/does not match/);
  });

  it("rejects role addresses, placeholders, image names, builders and other companies", () => {
    for (const l of ["bugreport", "bug-report", "support", "seo", "webmaster", "noreply", "no-reply", "privacy", "abuse", "example", "test"])
      expect(emailRejectReason(`${l}@brightpixel.com.my`, site), l).toBeDefined();
    expect(emailRejectReason("name@example.com", site)).toBeDefined();
    expect(emailRejectReason("logo@2x.png", site)).toBeDefined();
    expect(emailRejectReason("hello@wix.com", site)).toBeDefined();
    expect(emailRejectReason("studio@pixelcraftdesign.com", site)).toMatch(/does not match the website/); // the site's designer
    expect(emailRejectReason("a@@b.com", site)).toMatch(/format/);
  });

  it("allows a web or marketing agency's own email on its own website", () => {
    expect(emailRejectReason("partners@hubspot.com", { website: "https://www.hubspot.com" })).toBeUndefined();
    expect(emailRejectReason("hello@webflow.com", { website: "https://webflow.com" })).toBeUndefined();
    expect(emailRejectReason("hello@webflow.com", site)).toBeDefined();
    expect(emailRejectReason("support@hubspot.com", { website: "https://www.hubspot.com" })).toBeDefined(); // support@ never
  });

  it("keeps looking after a rejected email, needs MX, and dedupes only valid ones", async () => {
    const noMx = { website: "https://nomxstudio.com" };
    const r = await keepValidEmails(["support@nomxstudio.com", "hello@nomxstudio.com", "AMY@gmail.com", "amy@gmail.com"], noMx, mx);
    expect(r.valid).toEqual(["amy@gmail.com"]);
    expect(r.rejected.map((x) => x.address)).toEqual(["support@nomxstudio.com", "hello@nomxstudio.com"]);
    expect(r.rejected[1].reason).toMatch(/no mail server/);
  });

  it("reads emails only from visible text, mailto links and Cloudflare protection", () => {
    const html = `<head><title>x</title><meta content="meta@brightpixel.com.my"></head>
      <script>var dsn="bugreport@brightpixel.com.my"</script><script type="application/ld+json">{"email":"ld@brightpixel.com.my"}</script>
      <!-- old: old@brightpixel.com.my --><style>/* css@brightpixel.com.my */</style>
      <body><p>hello [at] brightpixel [dot] com [dot] my</p><a href="mailto:sales@brightpixel.com.my">Sales</a><div data-x="attr@brightpixel.com.my"></div></body>`;
    expect(extractEmails(html).sort()).toEqual(["hello@brightpixel.com.my", "sales@brightpixel.com.my"]);
  });
});

describe("Agency Finder applies the rules after a scan", () => {
  it("keeps valid emails and moves the others to rejectedEmails with the reason", async () => {
    const run = { demo: false, mx: { "brightpixel.com.my": true, "gmail.com": true } } as unknown as Run;
    const p = {
      placeId: "p1",
      website: "https://brightpixel.com.my",
      emails: [
        { address: "bugreport@brightpixel.com.my", type: "same-domain", mxValid: null },
        { address: "studio@designhaus.com", type: "other", mxValid: null },
        { address: "hello@brightpixel.com.my", type: "same-domain", mxValid: null },
      ],
    } as unknown as Agency;
    await applyMx(run, [p]);
    expect(p.emails.map((e) => e.address)).toEqual(["hello@brightpixel.com.my"]);
    expect(p.emails[0].mxValid).toBe(true);
    expect(p.rejectedEmails?.map((r) => r.address)).toEqual(["bugreport@brightpixel.com.my", "studio@designhaus.com"]);
  });
});

describe("re-check report (read-only)", () => {
  it("lists saved emails that fail, reports the named records, and changes nothing", async () => {
    const store = getStore();
    const now = Date.now();
    await store.saveRun({ id: "rc-run", createdAt: now, updatedAt: now, params: {}, demo: false, stage: "done", status: "done", counts: {}, progress: {}, log: [] } as unknown as Run);
    await store.upsertPlaces("rc-run", [
      { placeId: "a1", name: "Limitless Real Estate", website: "https://limitlessre.com", emails: [{ address: "webmaster@limitlessre.com", type: "same-domain", mxValid: true }] },
      { placeId: "a2", name: "Good Agency", website: "https://goodagency.my", emails: [{ address: "hello@goodagency.my", type: "same-domain", mxValid: true }] },
    ] as unknown as Agency[]);
    await saveJobRun({
      id: "rc-job",
      createdAt: now,
      status: "done",
      params: { keywords: [], remoteQueries: [], datePosted: "week" },
      queries: [],
      log: [],
      postings: [],
      filtered: [],
      companies: [{ id: "c1", name: "Acme Sdn Bhd", topJob: { employerWebsite: "https://acme.my" }, enrich: { at: now, emails: ["doug.hopkins@wixpress.com", "hr@acme.my"], notes: [] } }],
    } as unknown as JobRun);
    const agent = (o: Partial<SavedAgent>): SavedAgent => ({ placeId: "x", city: "Mesa", state: "AZ", term: "realtor", email: "", emailType: "Personal", emailPage: "", emailCheck: "Format and domain checked", website: "", siteKey: "", homeSearch: false, leadForm: false, agentsListed: 0, pages: 1, review: false, score: 0, scoreLines: [], foundAt: now, runId: "r", ...o }) as SavedAgent;
    await saveAgent(agent({ placeId: "s1", agentName: "Stefanie Johnson", website: "https://stefaniejohnsonaz.com", email: "stefanie@agentfire.com" }));
    await saveAgent(agent({ placeId: "s2", agentName: "Melissa Bailey", website: "https://melissabaileyhomes.com", email: "melissa@melissabaileyhomes.com" }));
    const before = JSON.stringify([await store.getPlaces("rc-run")]);

    const r = await buildRecheckReport({ mx: async () => true });
    const failing = r.failing.map((f) => `${f.tool}:${f.email}`);
    expect(failing).toContain("agencies:webmaster@limitlessre.com");
    expect(failing).toContain("jobs:doug.hopkins@wixpress.com");
    expect(failing).toContain("property:stefanie@agentfire.com");
    expect(failing).not.toContain("agencies:hello@goodagency.my");
    expect(failing).not.toContain("jobs:hr@acme.my");
    const named = Object.fromEntries(r.named.map((n) => [n.query, n.matches.map((m) => `${m.email}:${m.ok}`)]));
    expect(named["Stefanie Johnson"]).toEqual(["stefanie@agentfire.com:false"]);
    expect(named["Doug Hopkins"]).toEqual(["doug.hopkins@wixpress.com:false"]);
    expect(named["Melissa Bailey"]).toEqual(["melissa@melissabaileyhomes.com:true"]);
    expect(named["Limitless Real Estate"]).toEqual(["webmaster@limitlessre.com:false"]);
    expect(JSON.stringify([await store.getPlaces("rc-run")])).toBe(before); // nothing changed
  });
});
