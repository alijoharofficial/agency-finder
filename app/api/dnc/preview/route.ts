import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { applyDnc, loadDncIndex } from "@/lib/dnc";
import { dncPreviewSchema } from "@/lib/dnc-schemas";
import { getJobRun } from "@/lib/jobs/store";
import { getAgentRows } from "@/lib/property/rows";
import { getStore } from "@/lib/storage";

/** How many rows the next export would remove because of the Do Not Contact list (reads only). */
export const GET = handle(async (req: Request) => {
  const q = dncPreviewSchema.parse(Object.fromEntries(new URL(req.url).searchParams));
  const idx = await loadDncIndex();
  let removed = 0;
  if (idx.size) {
    if (q.tool === "agencies" && q.runId) {
      const places = await getStore().getPlaces(q.runId);
      removed = applyDnc(places, idx, (a) => ({ emails: [...a.emails.map((e) => e.address), a.dm?.email, ...(a.people ?? []).map((x) => x.email)], websites: [a.website] })).removed;
    } else if (q.tool === "jobs" && q.runId) {
      const run = await getJobRun(q.runId);
      if (run) removed = applyDnc(run.companies, idx, (c) => ({ emails: [c.enrich?.person?.email, c.enrich?.inbox, ...(c.enrich?.emails ?? [])], websites: [c.enrich?.website, c.topJob.employerWebsite] })).removed;
    } else if (q.tool === "property") {
      // Property exports: "New this run" (runId) or "All saved".
      const rows = await getAgentRows(idx, { runId: q.runId });
      removed = rows.filter((r) => r.doNotContact).length;
    }
  }
  return NextResponse.json({ ok: true, removed, listSize: idx.size });
});
