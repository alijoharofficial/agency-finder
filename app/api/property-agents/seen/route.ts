import { NextResponse } from "next/server";
import { handle, jsonError } from "@/lib/api";
import { seenActionSchema } from "@/lib/property/schemas";
import { recheckNoEmail, resetSeen, seenStats } from "@/lib/property/seen";
import { countSavedAgents } from "@/lib/property/store";

/** Seen-list counts (and saved agents, which the seen list never deletes). */
export const GET = handle(async () => NextResponse.json({ ok: true, seen: await seenStats(), savedAgents: await countSavedAgents() }));

/** "recheck": drop no_email entries so later searches check them again. "reset": empty the list (type RESET). */
export const POST = handle(async (req: Request) => {
  const body = seenActionSchema.parse(await req.json().catch(() => ({})));
  if (body.action === "recheck") {
    const removed = await recheckNoEmail();
    return NextResponse.json({ ok: true, removed, seen: await seenStats(), savedAgents: await countSavedAgents() });
  }
  if (body.confirm !== "RESET") return jsonError(400, 'Type RESET to confirm.');
  const removed = await resetSeen();
  return NextResponse.json({ ok: true, removed, seen: await seenStats(), savedAgents: await countSavedAgents() });
});
