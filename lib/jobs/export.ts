import "server-only";
import ExcelJS from "exceljs";
import { PDPA_NOTE } from "@/lib/export";
import { splitName } from "@/lib/crawler/people";
import { jobEmailRank } from "./group";
import { AGENCY_DUPLICATE_FLAG, TIER_ORDER, WORK_SETUP_LABEL, type JobCompany, type JobProfile, type JobRun } from "./types";

/** Leads tab columns — exact names and order for the outreach sheet. */
export const LEAD_COLUMNS = [
  "first_name",
  "email",
  "agency",
  "personal_line",
  "status",
  "last_step",
  "thread_id",
  "last_sent",
  "start_date",
  "job_title",
  "job_link",
  "posted_date",
  "job_type",
  "work_setup",
  "tier",
] as const;

export type LeadRow = Record<(typeof LEAD_COLUMNS)[number], string | number>;

export function personalLine(company: string, jobTitle: string): string {
  return `I saw ${company} is hiring a ${jobTitle}. I'm available to start immediately and can take this on full time, part time, on contract or as a freelancer, remote, hybrid or onsite.`;
}

/** The email a company's lead row uses: the decision-maker's, else the best role inbox. */
export function leadContact(c: JobCompany): {
  email?: string;
  firstName: string;
} {
  const e = c.enrich;
  const team = `${c.name} team`;
  if (e?.person?.email) {
    const first = splitName(e.person.name)?.first;
    return {
      email: e.person.email,
      firstName: first ? first.replace(/(^|[-'\s])(\p{L})/gu, (_m, a: string, b: string) => a + b.toUpperCase()) : team,
    };
  }
  // Inboxes (hr@, careers@, info@…) are greeted as "<Company> team".
  return {
    email: e?.inbox ?? e?.emails.find((x) => jobEmailRank(x) !== null),
    firstName: team,
  };
}

/** Active only for Job A / Job B with a confident match that is not already in agency outreach. */
export function leadStatus(c: JobCompany): "Active" | "Hold" {
  if (c.confidence === "Low" || c.needsCheck || c.flags?.includes(AGENCY_DUPLICATE_FLAG)) return "Hold";
  return c.tier === "Job A" || c.tier === "Job B" ? "Active" : "Hold";
}

/** One lead per company that has an email (job boards never). Active for Job A / Job B, Hold for the rest. */
export function buildLeads(run: JobRun): LeadRow[] {
  return [...run.companies]
    .sort((a, b) => TIER_ORDER.indexOf(a.tier) - TIER_ORDER.indexOf(b.tier) || b.score - a.score)
    .flatMap((c) => {
      if (c.label === "Job board") return [];
      const { email, firstName } = leadContact(c);
      if (!email) return [];
      const j = c.topJob;
      return [
        {
          first_name: firstName,
          email,
          agency: c.name,
          personal_line: personalLine(c.name, j.title),
          status: leadStatus(c),
          last_step: 0,
          thread_id: "",
          last_sent: "",
          start_date: "",
          job_title: j.title,
          job_link: j.applyLink ?? "",
          posted_date: j.postedAt ? j.postedAt.slice(0, 10) : "",
          job_type: j.employmentType ?? "",
          work_setup: WORK_SETUP_LABEL[j.workSetup],
          tier: c.tier,
        },
      ];
    });
}

/** CSV with one "email" column (unique) for an email verifier. */
export function buildEmailsCsv(run: JobRun): string {
  const emails = [...new Set(buildLeads(run).map((l) => String(l.email)))];
  return ["email", ...emails].join("\r\n") + "\r\n";
}

function styleHeader(ws: ExcelJS.Worksheet) {
  const row = ws.getRow(1);
  row.font = { bold: true, color: { argb: "FFFFFFFF" } };
  row.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF0B1B3A" },
  };
  row.alignment = { vertical: "middle" };
  row.height = 22;
  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: ws.columnCount },
  };
}

export async function buildJobsXlsx(run: JobRun, profile: JobProfile, extra: { dncRemoved?: number } = {}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Finder.io by TECH24";
  wb.created = new Date();
  const leads = buildLeads(run);

  // Summary
  const s = wb.addWorksheet("Summary");
  s.columns = [{ width: 34 }, { width: 18 }];
  s.addRow(["Finder.io — Job Finder"]).font = { bold: true, size: 14 };
  s.addRow(["Run", run.id]);
  s.addRow(["Created", new Date(run.createdAt).toISOString().replace("T", " ").slice(0, 16) + " UTC"]);
  s.addRow(["Date posted", run.params.datePosted]);
  s.addRow(["Searches", `${run.cursor} of ${run.queries.length}${run.demo ? " (demo data)" : ""}`]);
  s.addRow(["Jobs returned", run.rawCount]);
  s.addRow(["Duplicates removed", run.duplicates]);
  s.addRow(["Jobs kept", run.postings.length]);
  s.addRow(["Filtered out", run.filtered.length]);
  s.addRow(["Companies", run.companies.length]);
  s.addRow(["Leads with an email", leads.length]);
  s.addRow(["Removed by Do Not Contact", extra.dncRemoved ?? 0]);
  s.addRow([]);
  s.addRow(["Companies per tier", "Count"]).font = { bold: true };
  for (const t of TIER_ORDER) s.addRow([t, run.companies.filter((c) => c.tier === t).length]);
  s.addRow([]);
  s.addRow(["Match confidence (enriched)", "Count"]).font = { bold: true };
  for (const m of ["High", "Medium", "Low"] as const) s.addRow([m, run.companies.filter((c) => c.confidence === m).length]);
  s.addRow(["Needs check (no matching website)", run.companies.filter((c) => c.needsCheck).length]);
  s.addRow([AGENCY_DUPLICATE_FLAG, run.companies.filter((c) => c.flags?.includes(AGENCY_DUPLICATE_FLAG)).length]);
  s.addRow([]);
  s.addRow(["Kept jobs per job type", "Count"]).font = { bold: true };
  const types = new Map<string, number>();
  for (const p of run.postings) types.set(p.employmentType ?? "Not stated", (types.get(p.employmentType ?? "Not stated") ?? 0) + 1);
  for (const [t, n] of [...types].sort((a, b) => b[1] - a[1])) s.addRow([t, n]);
  s.addRow([]);
  s.addRow(["Minimum pay filter", `RM ${profile.minMonthlyPay.toLocaleString("en-MY")} / month`]);
  s.addRow(["Source", "JSearch (OpenWeb Ninja) via RapidAPI + public company websites"]);
  s.addRow(["Note", PDPA_NOTE]);

  // Jobs: all kept companies, sorted by score
  const j = wb.addWorksheet("Jobs");
  j.columns = [
    { header: "Company", key: "company", width: 30 },
    { header: "Label", key: "label", width: 11 },
    { header: "Label reason", key: "labelReason", width: 26 },
    { header: "Tier", key: "tier", width: 12 },
    { header: "Match confidence", key: "confidence", width: 12 },
    { header: "Lead status", key: "status", width: 10 },
    { header: "Flags", key: "flags", width: 26 },
    { header: "Score", key: "score", width: 8 },
    { header: "Job title", key: "title", width: 34 },
    { header: "Other open roles", key: "other", width: 10 },
    { header: "City", key: "city", width: 18 },
    { header: "Remote", key: "remote", width: 8 },
    { header: "Work setup", key: "setup", width: 11 },
    { header: "Posted", key: "posted", width: 12 },
    { header: "Job type", key: "type", width: 12 },
    { header: "Salary min (RM / month)", key: "salaryMin", width: 12 },
    { header: "Salary max (RM / month)", key: "salaryMax", width: 12 },
    { header: "Salary (as posted)", key: "salaryText", width: 22 },
    { header: "Apply link", key: "apply", width: 40 },
    { header: "Publisher", key: "publisher", width: 16 },
    { header: "Job ID", key: "jobId", width: 22 },
    { header: "Website", key: "website", width: 30 },
    { header: "Phone", key: "phone", width: 16 },
    { header: "Address", key: "address", width: 36 },
    { header: "Google Maps", key: "maps", width: 30 },
    { header: "Contact name", key: "dmName", width: 22 },
    { header: "Contact title", key: "dmTitle", width: 24 },
    { header: "Contact email", key: "dmEmail", width: 30 },
    { header: "Email status", key: "dmStatus", width: 14 },
    { header: "Contact LinkedIn", key: "dmLinkedin", width: 30 },
    { header: "Best inbox", key: "inbox", width: 28 },
    { header: "All emails", key: "emails", width: 40 },
    { header: "Match checks", key: "checks", width: 60 },
    { header: "Description (first 300 chars)", key: "desc", width: 60 },
  ];
  for (const c of [...run.companies].sort((a, b) => b.score - a.score)) {
    const p = c.topJob;
    const e = c.enrich;
    j.addRow({
      company: c.name,
      label: c.label,
      labelReason: c.labelReason ?? "",
      tier: c.tier,
      confidence: c.confidence ?? "",
      status: c.label === "Job board" ? "" : leadStatus(c),
      flags: [...(c.needsCheck ? ["Needs check"] : []), ...(c.flags ?? [])].join("; "),
      score: c.score,
      title: p.title,
      other: c.otherRoles,
      city: p.city ?? p.location ?? (p.isRemote ? "Remote" : ""),
      remote: p.isRemote ? "Yes" : "No",
      setup: WORK_SETUP_LABEL[p.workSetup],
      posted: p.postedAt?.slice(0, 10) ?? "",
      type: p.employmentType ?? "",
      salaryMin: p.salaryMin ?? (p.salaryMax === undefined ? (p.salaryMonthly ?? "") : ""),
      salaryMax: p.salaryMax ?? "",
      salaryText: p.salaryText ?? "",
      apply: p.applyLink ? { text: p.applyLink, hyperlink: p.applyLink } : "",
      publisher: p.publisher ?? "",
      jobId: p.jobId,
      website: e ? (e.website ?? "") : (p.employerWebsite ?? ""),
      phone: e?.phone ?? "",
      address: e?.address ?? "",
      maps: e?.mapsUrl ? { text: e.mapsUrl, hyperlink: e.mapsUrl } : "",
      dmName: e?.person?.name ?? "",
      dmTitle: e?.person?.title ?? "",
      dmEmail: e?.person?.email ?? "",
      dmStatus: e?.person?.status ?? "",
      dmLinkedin: e?.person?.linkedin ?? "",
      inbox: e?.inbox ?? "",
      emails: e?.emails.join("; ") ?? "",
      checks: e?.checks?.join(" · ") ?? "",
      desc: p.description,
    });
  }
  styleHeader(j);

  // Filtered out
  const f = wb.addWorksheet("Filtered out");
  f.columns = [
    { header: "Job", key: "job", width: 40 },
    { header: "Company", key: "company", width: 32 },
    { header: "Location", key: "location", width: 26 },
    { header: "Reason", key: "reason", width: 60 },
    { header: "Job ID", key: "jobId", width: 22 },
  ];
  for (const x of run.filtered)
    f.addRow({
      job: x.title,
      company: x.employer,
      location: x.location ?? "",
      reason: x.reason,
      jobId: x.jobId,
    });
  styleHeader(f);

  // Leads (exact headers)
  const l = wb.addWorksheet("Leads");
  l.columns = LEAD_COLUMNS.map((k) => ({
    header: k,
    key: k,
    width: k === "personal_line" ? 70 : k === "job_link" ? 40 : 18,
  }));
  for (const r of leads) l.addRow(r);
  styleHeader(l);

  return Buffer.from(await wb.xlsx.writeBuffer());
}
