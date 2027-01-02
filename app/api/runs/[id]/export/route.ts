import { handle, jsonError } from "@/lib/api";
import { myDate, recordExport } from "@/lib/exports-log";
import { applyDnc, loadDncIndex } from "@/lib/dnc";
import { buildCsv, buildXlsx } from "@/lib/export";
import { defaultSort } from "@/lib/pipeline/clean";
import { notFound } from "@/lib/pipeline/run";
import { exportQuerySchema } from "@/lib/schemas";
import { getStore } from "@/lib/storage";
import { toSummary } from "@/lib/types";

export const maxDuration = 30;

export const GET = handle(async (req: Request, ctx: RouteContext<"/api/runs/[id]/export">) => {
  const { id } = await ctx.params;
  const q = exportQuerySchema.parse(Object.fromEntries(new URL(req.url).searchParams));
  const store = getStore();
  const run = await store.getRun(id);
  if (!run) throw notFound();

  let places = (await store.getPlaces(id)).sort(defaultSort);
  if (!places.length && run.counts.kept > 0) {
    return jsonError(410, "Place details for this run have expired (Google data is kept for a limited time). Re-run the search to refresh.");
  }
  if (q.ids) {
    const set = new Set(q.ids);
    places = places.filter((p) => set.has(p.placeId));
  }
  // Rows without a valid email are exported only when asked for ("No email" view).
  if (q.view === "email" || q.onlyEmail) places = places.filter((p) => p.emails.length > 0);
  else if (q.view === "noEmail") places = places.filter((p) => !p.emails.length);
  if (q.verifiedOnly) places = places.filter((p) => p.dm?.status === "verified" && p.dm.email);
  // Do Not Contact: drop any agency whose email, decision-maker email or website domain is listed.
  const dnc = applyDnc(places, await loadDncIndex(), (a) => ({ emails: [...a.emails.map((e) => e.address), a.dm?.email, ...(a.people ?? []).map((x) => x.email)], websites: [a.website] }));
  places = dnc.kept;
  const statuses = await store.getStatuses(places.map((p) => p.placeId));

  const date = myDate();
  const base = `finder-io-agencies-${date}${q.view === "noEmail" ? "-no-email" : q.view === "email" || q.onlyEmail ? "-with-email" : ""}${q.verifiedOnly ? "-verified-dm" : ""}`;
  const url = new URL(req.url);
  // Selection exports (ids=…) are one-offs; only whole-run exports are listed for re-download.
  if (!q.ids) await recordExport({ tool: "agencies", fileName: `${base}.${q.format}`, url: `${url.pathname}${url.search}`, runId: id, rows: places.length, dncRemoved: dnc.removed });

  if (q.format === "csv") {
    return new Response(buildCsv(places, statuses), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${base}.csv"`,
        "Cache-Control": "no-store",
        "X-Dnc-Removed": String(dnc.removed),
      },
    });
  }
  const buf = await buildXlsx(places, statuses, toSummary(run), { dncRemoved: dnc.removed });
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${base}.xlsx"`,
      "Cache-Control": "no-store",
      "X-Dnc-Removed": String(dnc.removed),
    },
  });
});
