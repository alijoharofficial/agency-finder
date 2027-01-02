import { handle, jsonError } from "@/lib/api";
import { loadDncIndex } from "@/lib/dnc";
import { azDate, recordExport } from "@/lib/exports-log";
import { buildPropertyXlsx } from "@/lib/property/export";
import { getAgentRows } from "@/lib/property/rows";
import { propertyExportSchema } from "@/lib/property/schemas";

export const maxDuration = 30;

/** Export "New this run" (scope=run&runId=…) or "All saved". Never a row without an email; Do Not Contact always removed. */
export const GET = handle(async (req: Request) => {
  const url = new URL(req.url);
  const q = propertyExportSchema.parse(Object.fromEntries(url.searchParams));
  if (q.scope === "run" && !q.runId) return jsonError(400, "Pick a search to export.");
  let rows = await getAgentRows(await loadDncIndex(), { runId: q.scope === "run" ? q.runId : undefined });
  rows = rows.filter((r) => r.email);
  const dncRemoved = rows.filter((r) => r.doNotContact).length;
  rows = rows.filter((r) => !r.doNotContact).sort((a, b) => b.score - a.score);
  if (!rows.length && !dncRemoved) return jsonError(404, q.scope === "run" ? "This search found no new agents with email to export." : "No agents with email saved yet.");

  const fileName = `finder-io-property-agents-${azDate()}.xlsx`;
  const buf = await buildPropertyXlsx(rows, { scope: q.scope === "run" ? "New this run" : "All saved agents", dncRemoved, generatedAt: new Date() });
  await recordExport({ tool: "property", fileName, url: `${url.pathname}${url.search}`, runId: q.scope === "run" ? q.runId! : "all", rows: rows.length, dncRemoved });
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "no-store",
      "X-Dnc-Removed": String(dncRemoved),
    },
  });
});
