import { NextResponse } from "next/server";
import { z } from "zod";
import { handle } from "@/lib/api";
import { loadDncIndex } from "@/lib/dnc";
import { getAgentRows } from "@/lib/property/rows";
import { agentPatchSchema } from "@/lib/property/schemas";
import { patchUserFields } from "@/lib/property/store";

const q = z.object({ runId: z.string().max(60).optional() });

/** Saved agents with an email (all, or one run's new agents) and your own fields. */
export const GET = handle(async (req: Request) => {
  const { runId } = q.parse(Object.fromEntries(new URL(req.url).searchParams));
  return NextResponse.json({ ok: true, agents: await getAgentRows(await loadDncIndex(), { runId }) });
});

/** Change your own fields on one or many agents (bulk status change). */
export const PATCH = handle(async (req: Request) => {
  const { ids, patch } = agentPatchSchema.parse(await req.json().catch(() => ({})));
  await patchUserFields(ids, patch);
  return NextResponse.json({ ok: true, updated: ids.length });
});
