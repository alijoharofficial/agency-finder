import { NextResponse } from "next/server";
import { z } from "zod";
import { handle } from "@/lib/api";
import { getNextSteps, saveNextSteps } from "@/lib/next-steps";

const schema = z.object({
  tool: z.enum(["agencies", "jobs", "property"]),
  steps: z.array(z.string().trim().max(120)).max(12).transform((l) => l.filter(Boolean)),
});

export const PUT = handle(async (req: Request) => {
  const { tool, steps } = schema.parse(await req.json().catch(() => ({})));
  await saveNextSteps(tool, steps);
  return NextResponse.json({ ok: true, nextSteps: await getNextSteps() });
});
