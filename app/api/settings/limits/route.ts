import { NextResponse } from "next/server";
import { z } from "zod";
import { handle } from "@/lib/api";
import { BLOCK_AT, envLimits, getLimits, saveLimits, WARN_AT } from "@/lib/limits";

const n = z.coerce.number().int().min(0).max(1_000_000).optional();
const schema = z.object({ google: n, jsearch: n, hunter: n, snov: n, serper: n });

export const GET = handle(async () => NextResponse.json({ ok: true, limits: await getLimits(), defaults: envLimits(), warnAt: WARN_AT, blockAt: BLOCK_AT }));

export const PUT = handle(async (req: Request) => {
  const next = schema.parse(await req.json().catch(() => ({})));
  return NextResponse.json({ ok: true, limits: await saveLimits(next), defaults: envLimits(), warnAt: WARN_AT, blockAt: BLOCK_AT });
});
