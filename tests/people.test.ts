import { describe, expect, it } from "vitest";
import { decodeCfEmail, detectSignals, extractEmails, extractLinks, genericRank, isGenericEmail, isJunkEmail } from "@/lib/crawler/extract";
import {
  applyPattern,
  cleanPersonName,
  extractPeople,
  inferPattern,
  isDecisionMakerTitle,
  matchPeopleEmails,
  splitName,
  titleRank,
} from "@/lib/crawler/people";

const cf = (email: string, key = 0x5a) =>
  key.toString(16).padStart(2, "0") + [...email].map((c) => (c.charCodeAt(0) ^ key).toString(16).padStart(2, "0")).join("");

describe("email extraction — more sources", () => {
  it("decodes Cloudflare data-cfemail and /cdn-cgi/l/email-protection links", () => {
    expect(decodeCfEmail(cf("hello@agency.my"))).toBe("hello@agency.my");
    expect(decodeCfEmail("zz")).toBeNull();
    const html = `<a href="/cdn-cgi/l/email-protection#${cf("sales@agency.my")}">[email&#160;protected]</a>
      <span class="__cf_email__" data-cfemail="${cf("team@agency.my", 0x13)}">[email protected]</span>`;
    expect(extractEmails(html).sort()).toEqual(["sales@agency.my", "team@agency.my"]);
  });

  it("never reads emails from JSON-LD, meta tags, scripts, comments or attributes", () => {
    const html = `<head><meta name="contact" content="mailto:biz@agency.my"></head>
      <script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization",
        "contactPoint":[{"@type":"ContactPoint","email":"mailto:hello@agency.my"}]}</script>
      <script>window.cfg={report:"bugreport@vendor.io"}</script><!-- dev: ops@agency.my -->
      <img alt="x" data-owner="owner@agency.my"><a href="/x?to=ops%40agency.my">x</a>
      <p>Write to <a href="mailto:real@agency.my">us</a></p>`;
    expect(extractEmails(html)).toEqual(["real@agency.my"]);
  });

  it("handles %40, (at), {at}, spaced AT/DOT and entities", () => {
    expect(extractEmails("hello (at) agency (dot) com (dot) my")).toEqual(["hello@agency.com.my"]);
    expect(extractEmails("hello{at}agency{dot}my")).toEqual(["hello@agency.my"]);
    expect(extractEmails("hello at agency dot my")).toEqual(["hello@agency.my"]);
    expect(extractEmails("hi&#64;agency&#46;my")).toEqual(["hi@agency.my"]);
  });

  it("filters junk: images, example.com, sentry, wixpress, placeholders and vendors", () => {
    for (const e of [
      "banner@2x.png",
      "img_01@3x.jpeg",
      "a@example.com",
      "x@o123.ingest.sentry.io",
      "abc@sentry-next.wixpress.com",
      "your.email@agency.my",
      "firstname.lastname@agency.my",
      "placeholder@agency.my",
      "bounce@amazonses.com",
      "123456789012@agency.my",
      "550e8400-e29b-41d4-a716-446655440000@agency.my",
    ]) {
      expect(isJunkEmail(e), e).toBe(true);
    }
    expect(isJunkEmail("aisyah@agency.my")).toBe(false);
  });

  it("tells generic inboxes from personal ones and ranks them hello/contact before info/admin", () => {
    expect(isGenericEmail("hello@agency.my")).toBe(true);
    expect(isGenericEmail("info2@agency.my")).toBe(true);
    expect(isGenericEmail("aisyah.rahman@agency.my")).toBe(false);
    const sorted = ["admin@a.my", "info@a.my", "contact@a.my", "hello@a.my"].sort((a, b) => genericRank(a) - genericRank(b));
    expect(sorted).toEqual(["hello@a.my", "contact@a.my", "info@a.my", "admin@a.my"]);
  });

  it("detects agency services, hiring pages and contact forms", () => {
    const html = `<p>We do performance marketing and SEO.</p><a href="/careers">Careers</a>
      <form><input type="email"><textarea></textarea></form>`;
    expect(detectSignals(html, extractLinks(html, "https://a.my/"))).toEqual({ agencyKeywords: true, hiring: true, contactForm: true });
    expect(detectSignals("<p>Bakery</p>", [])).toEqual({ agencyKeywords: false, hiring: false, contactForm: false });
  });
});

describe("people extraction", () => {
  it("finds name/title pairs on team cards, inline and in JSON-LD", () => {
    const html = `
      <section><h2>Meet the team</h2>
        <div><h3>Aisyah Rahman</h3><p>Founder &amp; CEO</p></div>
        <div><h3>JASON ONG</h3><span>Head of Performance</span></div>
        <div><h4>Nurul Aina binti Abdullah</h4><p>Managing Director</p></div>
      </section>
      <p>Daniel Lim – Director of Growth</p>
      <p>Read more about our services</p><p>Digital Marketing</p>
      <script type="application/ld+json">{"@type":"Person","name":"Dato' Sri Kamal Hassan","jobTitle":"Chairman & Co-Founder"}</script>`;
    const people = extractPeople(html);
    const byName = Object.fromEntries(people.map((p) => [p.name, p.title]));
    expect(byName["Aisyah Rahman"]).toBe("Founder & CEO");
    expect(byName["Jason Ong"]).toBe("Head of Performance");
    expect(byName["Nurul Aina binti Abdullah"]).toBe("Managing Director");
    expect(byName["Daniel Lim"]).toBe("Director of Growth");
    expect(byName["Kamal Hassan"]).toBe("Chairman & Co-Founder");
    expect(people.some((p) => /services|marketing/i.test(p.name))).toBe(false);
    // founders sort first
    expect(titleRank(people[0].title)).toBe(0);
  });

  it("picks up 'founded by' sentences", () => {
    expect(extractPeople("<p>BrightPixel was founded in 2015 by Aisyah Rahman.</p>")).toEqual([
      { name: "Aisyah Rahman", title: "Founder", source: "website" },
    ]);
  });

  it("rejects things that are not names", () => {
    expect(cleanPersonName("Our Team")).toBeNull();
    expect(cleanPersonName("Kuala Lumpur")).toBeNull();
    expect(cleanPersonName("Call 03-1234 5678")).toBeNull();
    expect(cleanPersonName("Mr. Tan Wei Ming")).toBe("Tan Wei Ming");
  });

  it("ranks decision-maker titles", () => {
    expect(isDecisionMakerTitle("Co-Founder")).toBe(true);
    expect(isDecisionMakerTitle("Head of Digital")).toBe(true);
    expect(isDecisionMakerTitle("Managing Director")).toBe(true);
    expect(isDecisionMakerTitle("Creative Director")).toBe(false);
    expect(titleRank("Founder")).toBeLessThan(titleRank("CEO"));
    expect(titleRank("CEO")).toBeLessThan(titleRank("Director"));
  });
});

describe("email patterns", () => {
  it("splits names, dropping honorifics and Malay patronymics", () => {
    expect(splitName("Aisyah Rahman")).toEqual({ first: "aisyah", last: "rahman" });
    expect(splitName("Nurul Aina binti Abdullah")).toEqual({ first: "nurul", last: "aina" });
    expect(splitName("Dr. José Ramírez")).toEqual({ first: "jose", last: "ramirez" });
    expect(splitName("Madonna")).toEqual({ first: "madonna", last: undefined });
  });

  it("applies every supported pattern", () => {
    const n = "Aisyah Rahman";
    expect(applyPattern("{first}", n, "a.my")).toBe("aisyah@a.my");
    expect(applyPattern("{first}.{last}", n, "a.my")).toBe("aisyah.rahman@a.my");
    expect(applyPattern("{f}{last}", n, "a.my")).toBe("arahman@a.my");
    expect(applyPattern("{first}{l}", n, "a.my")).toBe("aisyahr@a.my");
    expect(applyPattern("{first}_{last}", n, "a.my")).toBe("aisyah_rahman@a.my");
    expect(applyPattern("{first}.{last}", "Madonna", "a.my")).toBeNull();
  });

  it("infers the company pattern from a named person's email", () => {
    const people = [{ name: "Jason Ong" }, { name: "Aisyah Rahman" }];
    expect(inferPattern(["hello@a.my", "jong@a.my"], people, "a.my")).toEqual({ pattern: "{f}{last}", basis: "matched" });
    expect(inferPattern(["aisyah_rahman@a.my"], people, "a.my")).toEqual({ pattern: "{first}_{last}", basis: "matched" });
    expect(inferPattern(["jasono@a.my"], people, "a.my")).toEqual({ pattern: "{first}{l}", basis: "matched" });
  });

  it("falls back to the email shape when no name matches, and ignores role inboxes", () => {
    expect(inferPattern(["mei.ling@a.my"], [], "a.my")).toEqual({ pattern: "{first}.{last}", basis: "shape" });
    expect(inferPattern(["hello@a.my", "info@a.my"], [], "a.my")).toBeNull();
    expect(inferPattern(["someone@gmail.com"], [], "a.my")).toBeNull();
  });

  it("attaches website emails to the matching people", () => {
    const people = matchPeopleEmails(
      [
        { name: "Aisyah Rahman", title: "CEO", source: "website" },
        { name: "Jason Ong", title: "Director", source: "website" },
      ],
      ["hello@a.my", "aisyah.rahman@a.my"],
    );
    expect(people[0].email).toBe("aisyah.rahman@a.my");
    expect(people[1].email).toBeUndefined();
  });
});
