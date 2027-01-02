import { handle, jsonError } from "@/lib/api";
import { loadDncIndex } from "@/lib/dnc";
import { azDate, recordExport } from "@/lib/exports-log";
import { buildPropertyXlsx } from "@/lib/property/export";
import { getAgentRows } from "@/lib/property/rows";
import { propertyExportSchema } from "@/lib/property/schemas";

export const maxDuration = 30;

/** Export agents: "Ready" only by default (scope=all for everything). Do Not Contact matches are always removed. */
export const GET = handle(async (req: Request) => {
  const url = new URL(req.url);
  const q = propertyExportSchema.parse(Object.fromEntries(url.searchParams));
  let rows = await getAgentRows(await loadDncIndex());
  if (q.ids) {
    const set = new Set(q.ids);
    rows = rows.filter((r) => set.has(r.placeId));
  }
  if (q.scope === "ready") rows = rows.filter((r) => r.status === "Ready");
  const dncRemoved = rows.filter((r) => r.doNotContact).length;
  rows = rows.filter((r) => !r.doNotContact).sort((a, b) => b.score - a.score);
  if (!rows.length && !dncRemoved) return jsonError(404, q.scope === "ready" ? 'No agents with status "Ready" — set some to Ready, or export all.' : "No agents to export yet.");

  const fileName = `finder-io-property-agents-${azDate()}.xlsx`;
  const buf = await buildPropertyXlsx(rows, { scope: q.scope === "ready" ? 'Status "Ready" only' : "All statuses", dncRemoved, generatedAt: new Date() });
  if (!q.ids) await recordExport({ tool: "property", fileName, url: `${url.pathname}${url.search}`, runId: "all", rows: rows.length, dncRemoved });
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "no-store",
      "X-Dnc-Removed": String(dncRemoved),
    },
  });
});
