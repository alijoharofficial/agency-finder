import { NextResponse } from "next/server";
import { handle, jsonError } from "@/lib/api";
import { addDnc, parseDncCsv } from "@/lib/dnc";
import { dncImportSchema } from "@/lib/dnc-schemas";

/** CSV import: one email or domain per line, optional second column = reason. */
export const POST = handle(async (req: Request) => {
  const { csv, reason } = dncImportSchema.parse(await req.json().catch(() => ({})));
  const { valid, invalid } = parseDncCsv(csv, reason || "Imported from CSV");
  if (!valid.length) return jsonError(400, `No emails or domains found${invalid.length ? ` (${invalid.length} invalid lines, e.g. ${invalid.slice(0, 3).join(", ")})` : ""}.`);
  const r = await addDnc(valid, "csv");
  return NextResponse.json({ ok: true, ...r, invalid: invalid.slice(0, 50), invalidCount: invalid.length });
});
