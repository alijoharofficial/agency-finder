import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { loadDncIndex } from "@/lib/dnc";
import { getAgentRows } from "@/lib/property/rows";
import { agentPatchSchema } from "@/lib/property/schemas";
import { patchUserFields } from "@/lib/property/store";

/** All saved agents with your own fields (status, licence checked, listing seen, notes). */
export const GET = handle(async () => NextResponse.json({ ok: true, agents: await getAgentRows(await loadDncIndex()) }));

/** Change your own fields on one or many agents (bulk status change). */
export const PATCH = handle(async (req: Request) => {
  const { ids, patch } = agentPatchSchema.parse(await req.json().catch(() => ({})));
  await patchUserFields(ids, patch);
  return NextResponse.json({ ok: true, updated: ids.length });
});
