import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { createJobRun } from "@/lib/jobs/pipeline";
import { createJobRunSchema } from "@/lib/jobs/schemas";
import { listJobRuns } from "@/lib/jobs/store";

export const GET = handle(async () => NextResponse.json({ ok: true, runs: await listJobRuns() }));

export const POST = handle(async (req: Request) => {
  const input = createJobRunSchema.parse(await req.json().catch(() => ({})));
  const run = await createJobRun(input);
  return NextResponse.json({ ok: true, run }, { status: 201 });
});
