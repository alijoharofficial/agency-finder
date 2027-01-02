import { handle } from "@/lib/api";
import { applyDnc, loadDncIndex } from "@/lib/dnc";
import { myDate, recordExport } from "@/lib/exports-log";
import { flagAgencyDuplicates, loadAgencyIndex } from "@/lib/jobs/agency-index";
import { buildEmailsCsv, buildJobsXlsx, buildLeads } from "@/lib/jobs/export";
import { jobExportSchema } from "@/lib/jobs/schemas";
import { getJobRun, getProfile } from "@/lib/jobs/store";
import { RunError } from "@/lib/pipeline/errors";

export const maxDuration = 30;

export const GET = handle(async (req: Request, ctx: RouteContext<"/api/jobs/runs/[id]/export">) => {
  const { id } = await ctx.params;
  const url = new URL(req.url);
  const { format } = jobExportSchema.parse(Object.fromEntries(url.searchParams));
  const run = await getJobRun(id);
  if (!run) throw new RunError("Job Finder run not found (it may have expired).", 404);
  // Dedupe against Agency Finder data right before export (flags "Already in agency outreach", status Hold).
  const agencies = await loadAgencyIndex().catch(() => null);
  if (agencies) flagAgencyDuplicates(run.companies, agencies);
  // Do Not Contact: drop companies whose emails or website domain are listed (export only; the run is unchanged).
  const dnc = applyDnc(run.companies, await loadDncIndex(), (c) => ({
    emails: [c.enrich?.person?.email, c.enrich?.inbox, ...(c.enrich?.emails ?? [])],
    websites: [c.enrich?.website, c.topJob.employerWebsite],
  }));
  run.companies = dnc.kept;
  const date = myDate(new Date(run.createdAt));
  const link = `${url.pathname}?format=${format}`;

  if (format === "emails") {
    const csv = buildEmailsCsv(run);
    const fileName = `finder-io-jobs-emails-${date}.csv`;
    await recordExport({
      tool: "jobs",
      fileName,
      url: link,
      runId: id,
      rows: csv.trim().split(/\r?\n/).length - 1,
      dncRemoved: dnc.removed,
    });
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Cache-Control": "no-store",
        "X-Dnc-Removed": String(dnc.removed),
      },
    });
  }
  const buf = await buildJobsXlsx(run, await getProfile(), { dncRemoved: dnc.removed });
  const fileName = `finder-io-jobs-${date}.xlsx`;
  await recordExport({
    tool: "jobs",
    fileName,
    url: link,
    runId: id,
    rows: buildLeads(run).length,
    dncRemoved: dnc.removed,
  });
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "no-store",
      "X-Dnc-Removed": String(dnc.removed),
    },
  });
});
