import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { runJSearchDebugTest } from "@/lib/jobs/debug";

export const maxDuration = 60;

/**
 * "Test 1 request": runs exactly the RapidAPI playground request once and returns its shape
 * (status, keys, data length, first job's keys). Never returns the key or request headers.
 */
export const POST = handle(async () => NextResponse.json(await runJSearchDebugTest()));
