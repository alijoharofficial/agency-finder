import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { buildRecheckReport } from "@/lib/shared/recheck";

export const maxDuration = 60;

/** Saved records whose emails fail the shared email rules. Read-only: nothing is changed. */
export const GET = handle(async () => NextResponse.json({ ok: true, report: await buildRecheckReport() }));
