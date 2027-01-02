import "server-only";
import ExcelJS from "exceljs";
import { AZ_LICENCE_LOOKUP, PROPERTY_COLUMNS, PROPERTY_TIMEZONE, type PropertyAgentRow } from "./types";

export type PropertyExportRow = Record<(typeof PROPERTY_COLUMNS)[number], string | number>;

/** One export row (every exported row has an email). */
export function toExportRow(a: PropertyAgentRow): PropertyExportRow {
  return {
    Agent: a.agentName ?? a.siteName ?? "",
    Brokerage: a.brokerage ?? "",
    City: a.city,
    Email: a.email,
    "Email type": a.emailType,
    "Email source page": a.emailPage,
    "Office phone": a.phone ?? "",
    Website: a.website,
    Score: a.score,
    "Licence checked": a.licenceChecked ? "Yes" : "No",
    "Listing seen": a.listingSeen ? "Yes" : "No",
    Status: a.status,
    Notes: a.notes,
  };
}

export async function buildPropertyXlsx(rows: PropertyAgentRow[], info: { scope: string; dncRemoved: number; generatedAt: Date }): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Finder.io by TECH24";
  wb.created = info.generatedAt;

  const ws = wb.addWorksheet("Agents", { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = PROPERTY_COLUMNS.map((h) => ({ header: h, key: h, width: h === "Notes" ? 40 : h === "Website" || h === "Email" || h === "Email source page" ? 32 : h === "Agent" || h === "Brokerage" ? 26 : 14 }));
  for (const r of rows) ws.addRow(toExportRow(r));
  const header = ws.getRow(1);
  header.height = 22;
  header.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0B1B3A" } };
    cell.alignment = { vertical: "middle" };
  });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: PROPERTY_COLUMNS.length } };
  for (const col of ["Website", "Email source page"]) ws.getColumn(col).eachCell({ includeEmpty: false }, (cell, n) => {
    if (n === 1 || !cell.value || !/^https?:\/\//.test(String(cell.value))) return;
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
    ["Email check", "Format and domain checked (valid format + the domain has mail servers). This does not prove the mailbox exists."],
    ["Source", "Google Places API (New) finds the businesses (only the Place ID is kept); name, phone, website and email come from each agent's own public website."],
    ["Note", "Nothing is guessed: missing names or phones are left blank. Every row has an email. Check the licence before contacting."],
  ];
  for (const l of lines) s.addRow(l);
  s.getRow(1).font = { bold: true, size: 14 };
  s.getColumn(1).font = { bold: true };

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf as ArrayBuffer);
}
