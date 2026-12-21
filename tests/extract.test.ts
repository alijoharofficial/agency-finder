import { describe, expect, it } from "vitest";
import {
  baseDomain,
  classifyEmail,
  decodeCfEmail,
  deobfuscate,
  extractEmails,
  extractLinks,
  extractSocials,
  findContactLinks,
  isJunkEmail,
  sortEmails,
} from "@/lib/crawler/extract";

describe("extractEmails", () => {
  it("finds plain and mailto emails, lower-cased and de-duplicated", () => {
    const html = `<p>Email Hello@BrightPixel.com.my.</p><a href="mailto:hello@brightpixel.com.my?subject=Hi">Mail</a>
      <a href="mailto:sales%40brightpixel.com.my">Sales</a>`;
    expect(extractEmails(html).sort()).toEqual(["hello@brightpixel.com.my", "sales@brightpixel.com.my"]);
  });

  it("decodes HTML entities", () => {
    expect(extractEmails("info&#64;agency.my")).toEqual(["info@agency.my"]);
    expect(extractEmails("info&#x40;agency&#46;my")).toEqual(["info@agency.my"]);
    expect(extractEmails("info&commat;agency&period;my")).toEqual(["info@agency.my"]);
  });

  it("decodes [at] / (dot) obfuscation", () => {
    expect(extractEmails("<span>hello [at] kancil [dot] com</span>")).toEqual(["hello@kancil.com"]);
    expect(extractEmails("hello(at)kancil(dot)com(dot)my")).toEqual(["hello@kancil.com.my"]);
    expect(extractEmails("contact AT rimba DOT my")).toEqual(["contact@rimba.my"]);
  });

  it("decodes Cloudflare email protection", () => {
    // "a@b.co" xor-encoded with key 0x42
    const key = 0x42;
    const hex = key.toString(16) + [..."a@b.co"].map((c) => (c.charCodeAt(0) ^ key).toString(16).padStart(2, "0")).join("");
    expect(decodeCfEmail(hex)).toBe("a@b.co");
    expect(extractEmails(`<span class="__cf_email__" data-cfemail="${hex}">[email protected]</span>`)).toContain("a@b.co");
  });

  it("ignores emails inside scripts' asset names and junk", () => {
    const html = `<img src="logo@2x.png"><img src="icon@3x.webp">
      <script>Sentry.init({dsn:"https://0123456789abcdef0123456789abcdef@o1.ingest.sentry.io/1"})</script>
      <p>name@example.com you@yourdomain.com real@agency.my</p>`;
    expect(extractEmails(html)).toEqual(["real@agency.my"]);
  });
});

describe("isJunkEmail", () => {
  it.each([
    "logo@2x.png",
    "hero-image@3x.jpg",
    "abc@sentry.io",
    "605a7baede844d278b89dc95ae0a9123@sentry-next.wixpress.com",
    "user@example.com",
    "test@test.com",
    "someone@domain.com",
    "noreply@agency.my",
    "x@foo.invalid",
  ])("flags %s", (e) => expect(isJunkEmail(e)).toBe(true));

  it.each(["hello@agency.my", "info@kancil.com.my", "studio.team@gmail.com"])("keeps %s", (e) =>
    expect(isJunkEmail(e)).toBe(false),
  );
});

describe("deobfuscate", () => {
  it("handles braces and spaces", () => {
    expect(deobfuscate("a {at} b {dot} com")).toBe("a@b.com");
  });
});

describe("classifyEmail / baseDomain", () => {
  it("handles Malaysian second-level domains", () => {
    expect(baseDomain("www.agency.com.my")).toBe("agency.com.my");
    expect(baseDomain("blog.agency.com")).toBe("agency.com");
  });
  it("classifies same-domain, free-mail and other", () => {
    expect(classifyEmail("hi@agency.com.my", "https://www.agency.com.my/")).toBe("same-domain");
    expect(classifyEmail("hi@mail.agency.com", "https://agency.com")).toBe("same-domain");
    expect(classifyEmail("agency@gmail.com", "https://agency.com")).toBe("free-mail");
    expect(classifyEmail("agency@yahoo.com.my", "https://agency.com")).toBe("free-mail");
    expect(classifyEmail("hi@partner.com", "https://agency.com")).toBe("other");
  });
  it("sorts same-domain and generic inboxes first", () => {
    const s = sortEmails([
      { address: "x@gmail.com", type: "free-mail" as const },
      { address: "zed@a.com", type: "same-domain" as const },
      { address: "hello@a.com", type: "same-domain" as const },
    ]);
    expect(s.map((e) => e.address)).toEqual(["hello@a.com", "zed@a.com", "x@gmail.com"]);
  });
});

describe("links & socials", () => {
  const html = `
    <a href="/contact-us">Contact</a>
    <a href="https://www.agency.my/tentang-kami">Tentang Kami</a>
    <a href="/services">Services</a>
    <a href="https://other.com/contact">Other</a>
    <a href="https://www.linkedin.com/company/agency-my/">in</a>
    <a href="https://www.facebook.com/sharer/sharer.php?u=x">share</a>
    <a href="https://facebook.com/agencymy">fb</a>
    <a href="https://www.instagram.com/p/abc123/">post</a>
    <a href="https://instagram.com/agency.my">ig</a>`;
  const links = extractLinks(html, "https://www.agency.my/");

  it("finds same-site contact/about links, contact first", () => {
    expect(findContactLinks(links, "https://www.agency.my/")).toEqual([
      "https://www.agency.my/contact-us",
      "https://www.agency.my/tentang-kami",
    ]);
  });

  it("extracts company social profiles, skipping share links and posts", () => {
    expect(extractSocials(links)).toEqual({
      linkedin: "https://www.linkedin.com/company/agency-my",
      facebook: "https://www.facebook.com/agencymy",
      instagram: "https://www.instagram.com/agency.my",
    });
  });
});
