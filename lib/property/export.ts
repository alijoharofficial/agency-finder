import "server-only";
import ExcelJS from "exceljs";
import { bestEmail } from "./score";
import { AZ_LICENCE_LOOKUP, PROPERTY_COLUMNS, PROPERTY_TIMEZONE, type PropertyAgentRow } from "./types";

export type PropertyExportRow = Record<(typeof PROPERTY_COLUMNS)[number], string | number>;

/** One export row. Email 1–3 and Reply are left blank for your outreach tracking. */
export function toExportRow(a: PropertyAgentRow): PropertyExportRow {
  const best = bestEmail(a.emails);
  return {
    Agent: a.agentName ?? a.name,
    Brokerage: a.brokerage ?? "",
    City: a.city,
    State: a.state,
    Email: best?.address ?? "",
    "Email source": best?.source ?? "",
    "Office phone": a.phone ?? "",
    Website: a.website ?? "",
    Score: a.score,
    "Licence checked": a.licenceChecked ? "Yes" : "No",
    "Listing seen": a.listingSeen ? "Yes" : "No",
    Status: a.status,
    "Email 1": "",
    "Email 2": "",
    "Email 3": "",
    Reply: "",
    "Do not contact": a.doNotContact ? "Yes" : "No",
    Notes: a.notes,
    Timezone: PROPERTY_TIMEZONE,
  };
}

export async function buildPropertyXlsx(rows: PropertyAgentRow[], info: { scope: string; dncRemoved: number; generatedAt: Date }): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Finder.io by TECH24";
  wb.created = info.generatedAt;

  const ws = wb.addWorksheet("Agents", { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = PROPERTY_COLUMNS.map((h) => ({ header: h, key: h, width: h === "Notes" ? 40 : h === "Website" || h === "Email" ? 32 : h === "Agent" || h === "Brokerage" ? 26 : 14 }));
  for (const r of rows) ws.addRow(toExportRow(r));
  const header = ws.getRow(1);
  header.height = 22;
  header.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0B1B3A" } };
    cell.alignment = { vertical: "middle" };
  });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: PROPERTY_COLUMNS.length } };
  ws.getColumn("Website").eachCell({ includeEmpty: false }, (cell, n) => {
    if (n === 1 || !cell.value) return;
    const url = String(cell.value);
    cell.value = { text: url, hyperlink: url };
    cell.font = { color: { argb: "FF0077A8" }, underline: true };
  });

  const s = wb.addWorksheet("Summary");
  s.columns = [{ width: 32 }, { width: 70 }];
  const lines: [string, string | number][] = [
    ["Finder.io — Property Agent Finder", ""],
    ["Generated", info.generatedAt.toISOString().replace("T", " ").slice(0, 16) + " UTC"],
    ["Rows", rows.length],
    ["Included", info.scope],
    ["Removed by Do Not Contact", info.dncRemoved],
    ["Timezone", `${PROPERTY_TIMEZONE} (Arizona does not use daylight saving)`],
    ["Licence lookup", AZ_LICENCE_LOOKUP],
    ["Source", "Google Places API (New) + each agent's own public website; Hunter / Snov.io only where you clicked Find email"],
    ["Note", "Emails, names and phones are only what was published or found — nothing is guessed. Check the licence before contacting."],
  ];
  for (const l of lines) s.addRow(l);
  s.getRow(1).font = { bold: true, size: 14 };
  s.getColumn(1).font = { bold: true };

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf as ArrayBuffer);
}
