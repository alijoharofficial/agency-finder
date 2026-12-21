import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { scanWebsite } from "@/lib/crawler/scan";

// A tiny local website to exercise the crawler end to end (no internet needed).
const hits: string[] = [];
let server: http.Server;
let base = "";

const pages: Record<string, { type: string; body: string; status?: number }> = {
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
};

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const path = (req.url ?? "/").split("?")[0];
    hits.push(path);
    const page = pages[path];
    if (!page) {
      res.writeHead(404, { "content-type": "text/html" }).end("not found");
      return;
    }
    res.writeHead(page.status ?? 200, { "content-type": page.type }).end(page.body.replaceAll("HOST", "kancil.test.my"));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe("scanWebsite (local integration)", () => {
  it("collects emails from contact pages, respects robots.txt and skips non-HTML", async () => {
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
    expect(r.pagesFetched).toBeLessThanOrEqual(5);
  });

  it("reports unreachable sites as failed", async () => {
    const r = await scanWebsite("http://127.0.0.1:9/");
    expect(r.state).toBe("failed");
  });
});
