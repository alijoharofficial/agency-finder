import "server-only";
import ExcelJS from "exceljs";
import { leadScore } from "@/lib/enrich/score";
import type { Agency, LeadStatus, RunSummary } from "@/lib/types";
import { LEAD_STATUS_LABEL } from "@/lib/types";

export const PDPA_NOTE = "Contact businesses respectfully; remove anyone who asks (Malaysia PDPA).";

const COLUMNS = [
  { key: "name", header: "Agency name" },
  { key: "address", header: "Address" },
  { key: "distanceKm", header: "Distance (km)" },
  { key: "phone", header: "Phone" },
  { key: "website", header: "Website" },
  { key: "emails", header: "Email(s)" },
  { key: "emailType", header: "Email type" },
  { key: "emailCheck", header: "Email domain check" },
  { key: "noEmailReason", header: "Why no email" },
  { key: "leadScore", header: "Lead score" },
  { key: "dmName", header: "Contact name" },
  { key: "dmTitle", header: "Title" },
  { key: "dmLinkedin", header: "Contact LinkedIn" },
  { key: "dmEmail", header: "Decision-maker email" },
  { key: "dmStatus", header: "Email status" },
  { key: "dmSource", header: "Source" },
  { key: "genericEmail", header: "Generic email" },
  { key: "linkedin", header: "Company LinkedIn" },
  { key: "facebook", header: "Facebook" },
  { key: "instagram", header: "Instagram" },
  { key: "rating", header: "Rating" },
  { key: "reviews", header: "Review count" },
  { key: "maps", header: "Google Maps" },
  { key: "status", header: "Status" },
  { key: "placeId", header: "Place ID" },
] as const;

type Row = Record<(typeof COLUMNS)[number]["key"], string | number>;

function toRow(a: Agency, status: LeadStatus | undefined): Row {
  const primary = a.emails[0];
  const mx = a.emails.length
    ? a.emails.every((e) => e.mxValid === true)
      ? "OK"
      : a.emails.some((e) => e.mxValid === false)
        ? "Some domains have no mail server"
        : "Not checked"
    : "";
  return {
    name: a.name,
    address: a.address,
    distanceKm: a.distanceKm,
    phone: a.phone ?? a.intlPhone ?? "",
    website: a.website ?? "",
    emails: a.emails.map((e) => e.address).join("; "),
    emailType: primary?.type ?? "",
    emailCheck: mx,
    noEmailReason: a.emails.length
      ? ""
      : !a.website
        ? "no website"
        : a.scan === "pending"
          ? "not scanned"
          : a.rejectedEmails?.length
            ? `email rejected: ${a.rejectedEmails[0].address} (${a.rejectedEmails[0].reason})`
            : (a.site?.reason ?? a.scanNote ?? ""),
    leadScore: leadScore(a),
    dmName: a.dm?.name ?? "",
    dmTitle: a.dm?.title ?? "",
    dmLinkedin: a.dm?.linkedin?.includes("/in/") ? a.dm.linkedin : "",
    dmEmail: a.dm?.email ?? "",
    dmStatus: a.dm?.status ?? "",
    dmSource: a.dm?.source ?? "",
    genericEmail: a.dm?.genericEmail ?? "",
    linkedin: a.socials.linkedin ?? "",
    facebook: a.socials.facebook ?? "",
    instagram: a.socials.instagram ?? "",
    rating: a.rating ?? "",
    reviews: a.reviewCount ?? "",
    maps: a.mapsUrl ?? "",
    status: LEAD_STATUS_LABEL[status ?? "new"],
    placeId: a.placeId,
  };
}

export async function buildXlsx(
  agencies: Agency[],
  statuses: Record<string, LeadStatus>,
  run: RunSummary,
  extra: { dncRemoved?: number } = {},
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Finder.io by TECH24";
  wb.created = new Date();

  const ws = wb.addWorksheet("Leads", { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = COLUMNS.map((c) => ({ header: c.header, key: c.key }));
  for (const a of agencies) ws.addRow(toRow(a, statuses[a.placeId]));

  const header = ws.getRow(1);
  header.height = 22;
  header.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0B1B3A" } };
    cell.alignment = { vertical: "middle" };
    cell.border = { bottom: { style: "thin", color: { argb: "FF00C2FF" } } };
  });
  header.getCell(1).note = PDPA_NOTE;
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: COLUMNS.length } };

  // Auto column widths (capped), clickable links.
  ws.columns.forEach((col, i) => {
    let max = COLUMNS[i].header.length;
    col.eachCell?.({ includeEmpty: false }, (cell) => {
      const len = String(cell.value ?? "").length;
      if (len > max) max = len;
    });
    col.width = Math.min(60, Math.max(10, max + 2));
  });
  for (const key of ["website", "dmLinkedin", "linkedin", "facebook", "instagram", "maps"] as const) {
    ws.getColumn(key).eachCell({ includeEmpty: false }, (cell, rowNumber) => {
      if (rowNumber === 1 || !cell.value) return;
      const url = String(cell.value);
      cell.value = { text: url, hyperlink: url };
      cell.font = { color: { argb: "FF0077A8" }, underline: true };
    });
  }
  ws.getColumn("distanceKm").numFmt = "0.00";

  const about = wb.addWorksheet("Read me");
  about.columns = [{ width: 28 }, { width: 90 }];
  const p = run.params;
  const rows: [string, string][] = [
    ["Important", PDPA_NOTE],
    ["Generated", new Date().toISOString()],
    ["Run", run.id + (run.demo ? " (demo data — not real businesses)" : "")],
    ["Centre", `${p.center.lat}, ${p.center.lng}`],
    ["Radius", `${p.radiusMiles} miles`],
    ["Keywords", p.keywords.join(", ")],
    ["Rows", String(agencies.length)],
    ["Removed by Do Not Contact", String(extra.dncRemoved ?? 0)],
    ["Source", "Google Places API (New) + public company websites (+ Serper / Hunter / Snov.io for decision-makers when connected)"],
    ["Email status", "verified = provider-verified or published on the company site · likely = accept-all/unknown · unverified_guess = company pattern applied · generic = role inbox only"],
  ];
  rows.forEach((r) => about.addRow(r));
  about.getColumn(1).font = { bold: true };
  about.getCell("B1").font = { bold: true, color: { argb: "FFB45309" } };

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf as ArrayBuffer);
}

function csvCell(v: string | number): string {
  const s = String(v ?? "");
  // Neutralise spreadsheet formula injection.
  const isPhone = /^\+\d[\d\s-]+$/.test(s);
  const safe = /^[=+\-@\t\r]/.test(s) && typeof v === "string" && !isPhone ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildCsv(agencies: Agency[], statuses: Record<string, LeadStatus>): string {
  const lines = [COLUMNS.map((c) => csvCell(c.header)).join(",")];
  for (const a of agencies) {
    const row = toRow(a, statuses[a.placeId]);
    lines.push(COLUMNS.map((c) => csvCell(row[c.key])).join(","));
  }
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}
