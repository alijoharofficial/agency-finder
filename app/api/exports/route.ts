import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { listExports } from "@/lib/exports-log";

export const GET = handle(async () => NextResponse.json({ ok: true, exports: await listExports() }));
