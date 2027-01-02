import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, describe, expect, it } from "vitest";
import { homepageVariants, scanWebsite } from "@/lib/crawler/scan";

// Tiny local websites to exercise the crawler end to end (no internet needed).
type Page = { type: string; body: string; status?: number; delayMs?: number };
const servers: http.Server[] = [];

async function site(pages: Record<string, Page>, hits: string[] = []): Promise<string> {
  const server = http.createServer((req, res) => {
    const path = (req.url ?? "/").split("?")[0];
    hits.push(path);
    const page = pages[path];
    if (!page) {
      res.writeHead(404, { "content-type": "text/html" }).end("not found");
      return;
    }
    const send = () => res.writeHead(page.status ?? 200, { "content-type": page.type }).end(page.body.replaceAll("HOST", "kancil.test.my"));
    if (page.delayMs) setTimeout(send, page.delayMs);
    else send();
  });
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

afterAll(async () => {
  for (const s of servers) {
    s.closeAllConnections();
    await new Promise<void>((r) => s.close(() => r()));
  }
});

describe("scanWebsite (local integration)", () => {
  it("collects emails from contact pages, respects robots.txt and skips non-HTML", async () => {
    const hits: string[] = [];
    const base = await site(
      {
        "/robots.txt": { type: "text/plain", body: "User-agent: *\nDisallow: /team-private\n" },
        "/": {
          type: "text/html; charset=utf-8",
          body: `<html><body><h1>Kancil Creative</h1>
            <a href="/hubungi-kami">Hubungi Kami</a>
            <a href="/team-private">Our team</a>
            <a href="/brochure.pdf">Contact brochure</a>
            <a href="https://www.linkedin.com/company/kancil-creative/">LinkedIn</a>
            <a href="https://www.facebook.com/sharer/sharer.php?u=x">Share</a>
            <img src="logo@2x.png"></body></html>`,
        },
        "/hubungi-kami": {
          type: "text/html",
          body: `<p>Email: studio [at] kancil [dot] test [dot] my</p><a href="mailto:hello@HOST?subject=Hi">mail</a><p>Gmail: kancil.studio@gmail.com</p>`,
        },
        "/about": { type: "text/html", body: `<p>Made by <a href="mailto:dev@webvendor.com">vendor</a></p>` },
        "/team-private": { type: "text/html", body: `<p>secret@HOST</p>` },
        "/brochure.pdf": { type: "application/pdf", body: "%PDF-1.4 pdf@HOST" },
      },
      hits,
    );
    const r = await scanWebsite(`${base}/`);
    expect(r.state).toBe("done");
    const addrs = r.emails.map((e) => e.address);
    expect(addrs).toContain("studio@kancil.test.my");
    expect(addrs).toContain("hello@kancil.test.my");
    expect(addrs).toContain("kancil.studio@gmail.com");
    expect(addrs).toContain("dev@webvendor.com"); // found on /about (fixed path)
    expect(addrs).not.toContain("secret@kancil.test.my"); // robots.txt disallowed
    expect(addrs).not.toContain("pdf@kancil.test.my"); // non-HTML skipped
    expect(addrs.some((a) => a.includes("2x"))).toBe(false);
    expect(hits).not.toContain("/team-private");
    expect(r.emails.find((e) => e.address === "kancil.studio@gmail.com")?.type).toBe("free-mail");
    expect(r.emails.find((e) => e.address === "dev@webvendor.com")?.type).toBe("other");
    expect(r.socials.linkedin).toBe("https://www.linkedin.com/company/kancil-creative");
    expect(r.socials.facebook).toBeUndefined();
    expect(r.site.pagesChecked.length).toBeLessThanOrEqual(6);
    expect(r.site.httpStatus).toBe(200);
    expect(r.note).toBeUndefined();
  });

  it("finds people with titles, personal emails, the email pattern and lead signals", async () => {
    const base = await site({
      "/": {
        type: "text/html",
        body: `<h1>We run Google Ads and SEO for Malaysian brands</h1><a href="/our-team">Meet the team</a><a href="/careers">Careers</a>`,
      },
      "/our-team": {
        type: "text/html",
        body: `<div class="card"><h3>Aisyah Rahman</h3><p>Founder &amp; CEO</p></div>
          <div class="card"><h3>Daniel Lim</h3><p>Head of Performance</p></div>
          <p>Write to <a href="mailto:aisyah.rahman@HOST">Aisyah</a> or hello@HOST</p>
          <script type="application/ld+json">{"@type":"Organization","email":"enquiry@HOST"}</script>`,
      },
    });
    const r = await scanWebsite(`${base}/`);
    expect(r.people.map((p) => [p.name, p.title])).toEqual([
      ["Aisyah Rahman", "Founder & CEO"],
      ["Daniel Lim", "Head of Performance"],
    ]);
    expect(r.people[0].email).toBe("aisyah.rahman@kancil.test.my");
    expect(r.emails.map((e) => e.address)).not.toContain("enquiry@kancil.test.my"); // only in a JSON-LD script — never read
    expect(r.site.agencyKeywords).toBe(true);
    expect(r.site.hiring).toBe(true);
  });

  it("explains why nothing was found: contact form only", async () => {
    const base = await site({
      "/": { type: "text/html", body: `<a href="/contact">Contact</a>` },
      "/contact": { type: "text/html", body: `<form class="wpcf7-form"><input type="email" name="e"><textarea></textarea></form>` },
    });
    const r = await scanWebsite(`${base}/`);
    expect(r.emails).toEqual([]);
    expect(r.note).toBe("contact form only");
    expect(r.site.reason).toBe("contact form only");
  });

  it("explains why nothing was found: no email on site", async () => {
    const base = await site({ "/": { type: "text/html", body: `<p>Nothing here</p>` } });
    const r = await scanWebsite(`${base}/`);
    expect(r.note).toBe("no email on site");
    expect(r.site.pagesChecked.length).toBe(6); // homepage + 5 fixed paths tried
  });

  it("reports blocked sites with their HTTP status", async () => {
    const base = await site({ "/": { type: "text/html", body: "Attention required", status: 403 } });
    const r = await scanWebsite(`${base}/`);
    expect(r.state).toBe("blocked");
    expect(r.note).toBe("blocked 403");
    expect(r.site.httpStatus).toBe(403);
  });

  it("reports unreachable sites as failed", async () => {
    const r = await scanWebsite("http://127.0.0.1:9/");
    expect(r.state).toBe("failed");
    expect(r.note).toBe("site unreachable");
  });

  it("tries https and www/non-www variants of the homepage", () => {
    expect(homepageVariants("http://agency.my/")).toEqual([
      "http://agency.my/",
      "https://agency.my/",
      "https://www.agency.my/",
      "http://www.agency.my/",
    ]);
  });
});
