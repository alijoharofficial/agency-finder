import { NextResponse } from "next/server";
import { handle, jsonError } from "@/lib/api";
import { addDnc, listDnc, normaliseDnc, removeDnc } from "@/lib/dnc";
import { dncAddSchema, dncRemoveSchema } from "@/lib/dnc-schemas";

export const GET = handle(async () => NextResponse.json({ ok: true, entries: await listDnc() }));

/** Add emails or domains (a URL becomes its domain). */
export const POST = handle(async (req: Request) => {
  const { values, reason } = dncAddSchema.parse(await req.json().catch(() => ({})));
  const valid = values.map((v) => ({ raw: v, n: normaliseDnc(v) }));
  const bad = valid.filter((v) => !v.n).map((v) => v.raw);
  if (bad.length === values.length) return jsonError(400, `Not an email or domain: ${bad.slice(0, 3).join(", ")}`);
  const r = await addDnc(
    valid.flatMap((v) => (v.n ? [{ ...v.n, reason: reason || "Added by hand" }] : [])),
    "manual",
  );
  return NextResponse.json({ ok: true, ...r, invalid: bad });
});

export const DELETE = handle(async (req: Request) => {
  const { ids } = dncRemoveSchema.parse(await req.json().catch(() => ({})));
  return NextResponse.json({ ok: true, removed: await removeDnc(ids) });
});
