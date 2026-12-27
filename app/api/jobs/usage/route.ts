import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { jsearchUsage } from "@/lib/jobs/jsearch";

export const GET = handle(async () => NextResponse.json({ ok: true, usage: await jsearchUsage() }));
