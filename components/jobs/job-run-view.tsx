"use client";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  Briefcase,
  Building2,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Filter,
  Globe,
  Loader2,
  MailCheck,
  Phone,
  Plus,
  RotateCcw,
  Sparkles,
  Square,
  Target,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AnimatedNumber } from "@/components/animated-number";
import { formatMyDate } from "@/components/dashboard/home";
import { PageHeader } from "@/components/page-header";
import { Stat } from "@/components/runs/jobs-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch, useApi } from "@/lib/client";
import { TIER_ORDER, WORK_SETUP_LABEL, type JobCompany, type JobRun, type JobTier } from "@/lib/jobs/types";
import { cn } from "@/lib/utils";
import type { JSearchUsageInfo } from "./jobs-home";
import { DncNote } from "@/components/dnc/dnc-note";

const MAX_RETRIES = 3;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Tab = "companies" | "jobs" | "filtered" | "activity";

export const TIER_VARIANT: Record<JobTier, "success" | "accent" | "default" | "violet" | "warning" | "outline"> = {
  "Job A": "success",
  "Job B": "accent",
  "Job C": "default",
  Recruiter: "violet",
  "Big brand": "warning",
  "Job board": "outline",
  "Not enriched": "outline",
};

const LABEL_VARIANT: Record<JobCompany["label"], "outline" | "violet" | "warning" | "danger"> = {
  SME: "outline",
  Recruiter: "violet",
  "Big brand": "warning",
  "Job board": "danger",
};
const CONFIDENCE_VARIANT = {
  High: "success",
  Medium: "accent",
  Low: "danger",
} as const;

function salaryLabel(j: JobCompany["topJob"]): string | null {
  const lo = j.salaryMin;
  const hi = j.salaryMax;
  const f = (n: number) => n.toLocaleString("en-MY");
  if (lo && hi && lo !== hi) return `RM ${f(lo)}–${f(hi)}/mo`;
  const one = hi ?? lo ?? j.salaryMonthly;
  return one ? `RM ${f(one)}/mo` : null;
}

function CompanyBadges({ c }: { c: JobCompany }) {
  return (
    <>
      {c.confidence && (
        <Badge variant={CONFIDENCE_VARIANT[c.confidence]} title="How sure we are the website, emails and contact belong to this company">
          {c.confidence} match
        </Badge>
      )}
      {c.needsCheck && (
        <Badge variant="warning" title="No website could be matched to this company — check by hand">
          Needs check
        </Badge>
      )}
      {c.flags?.map((f) => (
        <Badge key={f} variant="danger">
          {f}
        </Badge>
      ))}
    </>
  );
}

export function JobRunView({ id }: { id: string }) {
  const [run, setRun] = useState<JobRun | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [tab, setTab] = useState<Tab>("companies");
  const [tierFilter, setTierFilter] = useState<JobTier | "all">("all");
  const [emailView, setEmailView] = useState<"email" | "unchecked" | "noEmail">("email");
  const [enriching, setEnriching] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState<{ done: number; total: number } | null>(null);
  const bulkStop = useRef(false);
  const mounted = useRef(true);
  const gen = useRef(0);
  const usage = useApi<{ usage: JSearchUsageInfo }>("/api/jobs/usage");
  const reloadUsage = usage.reload;
  const [clientLog, setClientLog] = useState<JobRun["log"]>([]);

  const addLog = useCallback((msg: string, level: "info" | "warn" | "error") => setClientLog((l) => [...l.slice(-40), { at: Date.now(), msg, level }]), []);

  const drive = useCallback(async () => {
    const g = ++gen.current;
    const alive = () => mounted.current && gen.current === g;
    let failures = 0;
    while (alive()) {
      try {
        const { run: r } = await apiFetch<{ run: JobRun }>(`/api/jobs/runs/${id}/step`, { method: "POST", noRedirect: true });
        failures = 0;
        if (!alive()) return;
        setRun(r);
        void reloadUsage();
        if (r.status !== "running") {
          if (r.status === "done") toast.success(`Done — ${r.companies.length} companies, ${r.postings.length} jobs kept`);
          else if (r.stopReason) toast.error(r.stopReason, { duration: 10000 });
          return;
        }
      } catch (e) {
        if (!alive()) return;
        failures++;
        const msg = (e as Error).message;
        if (failures > MAX_RETRIES) {
          addLog(`Search step failed: ${msg} Paused after ${MAX_RETRIES} retries — press Resume.`, "error");
          toast.error(`Paused: ${msg}`, { id: "job-step" });
          setPaused(true);
          return;
        }
        const wait = 1000 * 2 ** (failures - 1);
        addLog(`Search step failed: ${msg} Retrying in ${wait / 1000}s (${failures}/${MAX_RETRIES}).`, "warn");
        toast.error(msg, {
          id: "job-step",
          description: `Retry ${failures} of ${MAX_RETRIES}`,
        });
        await sleep(wait);
      }
    }
  }, [id, addLog, reloadUsage]);

  useEffect(() => {
    mounted.current = true;
    apiFetch<{ run: JobRun }>(`/api/jobs/runs/${id}`)
      .then(({ run: r }) => {
        if (!mounted.current) return;
        setRun(r);
        if (r.status === "running") void drive();
      })
      .catch((e) => mounted.current && setLoadError((e as Error).message));
    const genRef = gen;
    return () => {
      mounted.current = false;
      genRef.current++;
    };
  }, [id, drive]);

  const updateCompany = (c: JobCompany) => setRun((r) => (r ? { ...r, companies: r.companies.map((x) => (x.id === c.id ? c : x)) } : r));

  async function enrichOne(c: JobCompany, includeBigBrand = false, useCredits = false): Promise<boolean> {
    setEnriching((s) => new Set(s).add(c.id));
    try {
      for (let attempt = 0; ; attempt++) {
        try {
          const { company } = await apiFetch<{ company: JobCompany }>(`/api/jobs/runs/${id}/enrich`, {
            method: "POST",
            body: JSON.stringify({ companyId: c.id, includeBigBrand, useCredits }),
          });
          updateCompany(company);
          return true;
        } catch (e) {
          const msg = (e as Error).message;
          if (/busy/i.test(msg) && attempt < MAX_RETRIES) {
            await sleep(1500 * (attempt + 1));
            continue;
          }
          addLog(`Enrich ${c.name} failed: ${msg}`, "error");
          toast.error(`${c.name}: ${msg}`);
          return false;
        }
      }
    } finally {
      setEnriching((s) => {
        const n = new Set(s);
        n.delete(c.id);
        return n;
      });
    }
  }

  const queue = useMemo(() => (run ? run.companies.filter((c) => c.label !== "Big brand" && c.label !== "Job board" && !c.enrich) : []), [run]);

  async function enrichAll() {
    if (!queue.length) return;
    bulkStop.current = false;
    const list = [...queue];
    setBulk({ done: 0, total: list.length });
    addLog(`Enriching ${list.length} SME + Recruiter companies (big brands and job boards skipped).`, "info");
    let ok = 0;
    for (let i = 0; i < list.length; i++) {
      if (bulkStop.current || !mounted.current) {
        addLog(`Enrichment stopped after ${i} of ${list.length}.`, "warn");
        break;
      }
      if (await enrichOne(list[i])) ok++;
      setBulk({ done: i + 1, total: list.length });
    }
    setBulk(null);
    toast.success(`Enrichment finished — ${ok} of ${list.length} companies enriched`);
  }

  const [reprocessing, setReprocessing] = useState(false);
  async function reprocess() {
    setReprocessing(true);
    try {
      const { run: r } = await apiFetch<{ run: JobRun }>(`/api/jobs/runs/${id}/reprocess`, { method: "POST" });
      setRun(r);
      const changed = r.lastReprocess ? ` · ${r.lastReprocess.changed} companies changed, ${r.lastReprocess.removed} removed` : "";
      toast.success(
        `Re-processed — ${r.rawCount} jobs returned, ${r.postings.length} kept, ${r.filtered.length} filtered out, ${r.companies.length} companies${changed} (no requests used)`,
      );
    } catch (e) {
      addLog(`Re-process failed: ${(e as Error).message}`, "error");
      toast.error((e as Error).message);
    } finally {
      setReprocessing(false);
    }
  }

  async function stop() {
    gen.current++;
    try {
      const { run: r } = await apiFetch<{ run: JobRun }>(`/api/jobs/runs/${id}/stop`, { method: "POST" });
      setRun(r);
      toast.success("Stopped — results so far are kept");
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  if (loadError) {
    return (
      <Card>
        <CardContent className="space-y-3 p-6">
          <p className="text-danger">{loadError}</p>
          <Button asChild variant="outline">
            <Link href="/jobs">Back to Job Finder</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }
  if (!run) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-12 w-72" />
        <Skeleton className="h-44 rounded-2xl" />
        <Skeleton className="h-96 rounded-2xl" />
      </div>
    );
  }

  const running = run.status === "running";
  const u = usage.data?.usage;
  const pct = run.queries.length ? (100 * run.cursor) / run.queries.length : 0;
  const current = run.queries[run.cursor];
  const tiers = TIER_ORDER.map((t) => [t, run.companies.filter((c) => c.tier === t).length] as const).filter(([, n]) => n > 0);
  const byTier = tierFilter === "all" ? run.companies : run.companies.filter((c) => c.tier === tierFilter);
  const emailCounts = { email: 0, unchecked: 0, noEmail: 0 };
  for (const c of byTier) emailCounts[emailState(c)]++;
  const companies = byTier.filter((c) => emailState(c) === emailView);
  const log = [...run.log, ...clientLog].sort((a, b) => b.at - a.at);

  return (
    <>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            Job Finder run <span className="font-mono text-xl text-muted-foreground">{run.id.slice(0, 8)}</span>
            <Badge variant={running ? "accent" : run.status === "done" ? "success" : "warning"} className="capitalize">
              {running ? (paused ? "Paused" : "Searching") : run.status}
            </Badge>
            {run.demo && <Badge variant="violet">Demo data</Badge>}
            {run.debug && <Badge variant="outline">Test request</Badge>}
            {(run.errors?.length ?? 0) > 0 && (
              <button onClick={() => setTab("activity")} title="Show in Activity">
                <Badge variant="danger">
                  {run.errors!.length} search
                  {run.errors!.length === 1 ? "" : "es"} failed
                </Badge>
              </button>
            )}
          </span>
        }
        description={`${formatMyDate(run.createdAt, true)} · ${run.queries.length} searches · posted in the ${run.params.datePosted === "3days" ? "last 3 days" : `last ${run.params.datePosted}`}`}
        actions={
          <>
            {running && (
              <Button variant="outline" onClick={stop}>
                <Square /> Stop
              </Button>
            )}
            {running && paused && (
              <Button
                variant="accent"
                onClick={() => {
                  setPaused(false);
                  addLog("Resumed by you.", "info");
                  void drive();
                }}
              >
                Resume
              </Button>
            )}
            {!running && !run.demo && ((run.rawSaved?.length ?? 0) > 0 || run.postings.length > 0) && (
              <Button
                variant="outline"
                onClick={reprocess}
                disabled={reprocessing || Boolean(bulk)}
                title="Re-apply the current filters and matching rules to the saved JSearch responses (kept 7 days) and stored enrichment — no new requests"
              >
                {reprocessing ? <Loader2 className="animate-spin" /> : <RotateCcw />} Re-process saved results
              </Button>
            )}
            <Button asChild variant="accent" disabled={running}>
              <a
                href={`/api/jobs/runs/${run.id}/export?format=xlsx`}
                download
                aria-disabled={running}
                className={cn(running && "pointer-events-none opacity-50")}
              >
                <FileSpreadsheet /> Export .xlsx
              </a>
            </Button>
            <Button asChild variant="outline">
              <a href={`/api/jobs/runs/${run.id}/export?format=emails`} download className={cn(running && "pointer-events-none opacity-50")}>
                <Download /> Emails CSV
              </a>
            </Button>
            <DncNote tool="jobs" runId={run.id} />
            <Button asChild variant="ghost">
              <Link href="/jobs#new">
                <Plus /> New search
              </Link>
            </Button>
          </>
        }
      />

      {run.lastReprocess && <ReprocessCard s={run.lastReprocess} />}

      {run.stopReason && run.status === "stopped" && (
        <div role="alert" className="mb-4 flex items-start gap-3 rounded-2xl border border-warning/40 bg-warning/10 p-4 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
          <div>
            <p className="font-medium">
              Search stopped at {run.cursor} of {run.queries.length}
            </p>
            <p className="text-muted-foreground">{run.stopReason}</p>
          </div>
        </div>
      )}

      {(run.errors?.length ?? 0) > 0 && (
        <div role="alert" className="mb-4 rounded-2xl border border-danger/40 bg-danger/8 p-4 text-sm">
          <p className="flex items-center gap-2 font-medium text-danger">
            <AlertTriangle className="size-4" /> {run.errors!.length} search
            {run.errors!.length === 1 ? "" : "es"} failed — these are errors, not &quot;0 jobs&quot;
          </p>
          <ul className="mt-2 space-y-1">
            {run.errors!.slice(-8).map((e, i) => (
              <li key={`${e.at}-${i}`} className="text-muted-foreground">
                <span className="font-medium text-foreground">“{e.q}”</span> — {e.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      <Card className="mb-4">
        <CardContent className="space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="min-w-0 truncate">
              {running ? (
                <>
                  Search {run.cursor + 1} of {run.queries.length}: <span className="font-medium">“{current?.q}”</span>
                </>
              ) : (
                <>Searches complete</>
              )}
            </span>
            <span className="tabular-nums text-muted-foreground">
              {run.cursor} / {run.queries.length}
            </span>
          </div>
          <Progress value={pct} active={running && !paused} label="Search progress" />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Stat icon={Briefcase} label="Jobs returned" value={run.rawCount} />
            <Stat icon={Target} label="Kept" value={run.postings.length} tone="success" />
            <Stat icon={Filter} label="Filtered out" value={run.filtered.length} />
            <Stat icon={Copy} label="Duplicates" value={run.duplicates} />
            <Stat icon={Building2} label="Companies" value={run.companies.length} />
            <Stat icon={Globe} label="JSearch requests" value={run.demo ? "demo" : `${run.requestsUsed}`} />
          </div>
          {u && !run.demo && (
            <p className="text-xs text-muted-foreground">
              <span className="tabular-nums">
                {u.used} of {u.limit}
              </span>{" "}
              JSearch requests used this month ({u.left} left).
            </p>
          )}
        </CardContent>
      </Card>

      {!running && run.companies.length > 0 && (
        <Card className="mb-4">
          <CardHeader className="flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Sparkles className="size-4 text-link" /> Enrich companies
              </CardTitle>
              <CardDescription className="mt-1">
                Google Places → website scan (hr@ / careers@ first) → Hunter → Snov.io. Uses your free-tier limits; big brands are skipped unless you enrich
                them one by one.
              </CardDescription>
            </div>
            {bulk ? (
              <Button variant="outline" onClick={() => (bulkStop.current = true)}>
                <Square /> Stop
              </Button>
            ) : (
              <Button variant="accent" onClick={enrichAll} disabled={!queue.length || enriching.size > 0}>
                <Sparkles /> Enrich all SME + Recruiter ({queue.length})
              </Button>
            )}
          </CardHeader>
          <CardContent className="space-y-3">
            {bulk && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Enriching…</span>
                  <span className="tabular-nums">
                    {bulk.done} / {bulk.total}
                  </span>
                </div>
                <Progress value={(100 * bulk.done) / bulk.total} active label="Enrichment progress" />
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {tiers.map(([t, n]) => (
                <button key={t} onClick={() => setTierFilter(tierFilter === t ? "all" : t)} className="rounded-full" aria-pressed={tierFilter === t}>
                  <Badge variant={TIER_VARIANT[t]} className={cn("cursor-pointer px-3 py-1 text-sm", tierFilter === t && "ring-2 ring-ring")}>
                    {t} · <AnimatedNumber value={n} />
                  </Badge>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <div role="tablist" aria-label="Results" className="mb-3 flex gap-1 overflow-x-auto rounded-xl border bg-muted/30 p-1">
        {(
          [
            ["companies", `Companies (${run.companies.length})`],
            ["jobs", `All jobs (${run.postings.length})`],
            ["filtered", `Filtered out (${run.filtered.length})`],
            ["activity", "Activity"],
          ] as [Tab, string][]
        ).map(([k, label]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={cn(
              "relative shrink-0 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
              tab === k ? "text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {tab === k && (
              <motion.span
                layoutId="job-tab"
                className="absolute inset-0 rounded-lg bg-card shadow-sm"
                transition={{ type: "spring", stiffness: 400, damping: 32 }}
              />
            )}
            <span className="relative">{label}</span>
          </button>
        ))}
      </div>

      <AnimatePresence mode="wait">
        <motion.div key={tab} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
          {tab === "companies" && (
            <Card>
              <CardContent className="p-0">
                <div className="flex items-center justify-between gap-2 border-b p-3">
                  <div role="tablist" aria-label="Email" className="inline-flex flex-wrap rounded-xl border bg-muted/40 p-1 text-sm">
                    {(
                      [
                        ["email", `With email (${emailCounts.email})`],
                        ["unchecked", `Not checked yet (${emailCounts.unchecked})`],
                        ["noEmail", `No email (${emailCounts.noEmail})`],
                      ] as const
                    ).map(([k, label]) => (
                      <button
                        key={k}
                        role="tab"
                        type="button"
                        aria-selected={emailView === k}
                        onClick={() => setEmailView(k)}
                        className={cn("rounded-lg px-3 py-1 font-medium transition-colors", emailView === k ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground")}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <Select aria-label="Tier" value={tierFilter} onChange={(e) => setTierFilter(e.target.value as JobTier | "all")} className="h-9 w-40">
                    <option value="all">All tiers</option>
                    {TIER_ORDER.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </Select>
                </div>
                {companies.length ? (
                  <CompanyTable
                    companies={companies}
                    enriching={enriching}
                    disabled={running || Boolean(bulk)}
                    onEnrich={(c) => enrichOne(c, c.label === "Big brand")}
                    onCredits={(c) => {
                      if (window.confirm(`Use Hunter / Snov.io credits to look for an email at ${c.name}? Only emails on the company's own domain are kept; nothing is guessed.`))
                        void enrichOne(c, c.label === "Big brand", true);
                    }}
                  />
                ) : (
                  <p className="p-8 text-center text-sm text-muted-foreground">
                    {running
                      ? "Companies appear as searches finish…"
                      : emailView === "email" && emailCounts.unchecked
                        ? `No companies with a checked email yet — ${emailCounts.unchecked} not checked yet. Use “Enrich” (free website check) first.`
                        : "No companies match."}
                  </p>
                )}
              </CardContent>
            </Card>
          )}
          {tab === "jobs" && <JobsTable run={run} />}
          {tab === "filtered" && <FilteredTable run={run} />}
          {tab === "activity" && (
            <Card>
              <CardContent className="p-5">
                <ol className="space-y-2 text-sm">
                  {log.map((l, i) => (
                    <li key={`${l.at}-${i}`} className="flex gap-3">
                      <span className="shrink-0 tabular-nums text-xs text-muted-foreground">
                        {new Date(l.at).toLocaleTimeString("en-MY", {
                          timeZone: "Asia/Kuala_Lumpur",
                        })}
                      </span>
                      <span className={cn(l.level === "error" && "text-danger", l.level === "warn" && "text-warning")}>{l.msg}</span>
                    </li>
                  ))}
                </ol>
              </CardContent>
            </Card>
          )}
        </motion.div>
      </AnimatePresence>
    </>
  );
}

function ContactCell({ c }: { c: JobCompany }) {
  const e = c.enrich;
  if (!e) return <span className="text-xs text-muted-foreground">Not enriched</span>;
  return (
    <div className="space-y-1 text-xs">
      {e.person && (
        <p>
          <span className="font-medium text-foreground">{e.person.name}</span>
          {e.person.title && <span className="text-muted-foreground"> · {e.person.title}</span>}
        </p>
      )}
      {e.person?.email && (
        <p className="flex flex-wrap items-center gap-1.5 font-mono">
          {e.person.email}
          <Badge variant={e.person.status === "verified" ? "success" : e.person.status === "likely" ? "accent" : "warning"} className="font-sans">
            {e.person.status === "unverified_guess" ? "guess" : e.person.status}
          </Badge>
        </p>
      )}
      {e.inbox && (
        <p className="flex items-center gap-1 font-mono text-muted-foreground">
          <MailCheck className="size-3" aria-hidden /> {e.inbox}
        </p>
      )}
      {e.phone && (
        <p className="flex items-center gap-1 text-muted-foreground">
          <Phone className="size-3" aria-hidden /> {e.phone}
        </p>
      )}
      {!e.person && !e.inbox && !e.phone && (
        <p className="text-muted-foreground">{e.checks?.find((x) => x.includes("✗")) ?? e.notes.slice(-1)[0] ?? "Nothing found"}</p>
      )}
      {e.checks?.some((x) => x.includes("✗")) && (
        <details className="text-muted-foreground">
          <summary className="cursor-pointer select-none">Match checks</summary>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {e.checks.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** "email": a checked email; "unchecked": website not checked yet; "noEmail": checked, nothing valid. */
function emailState(c: JobCompany): "email" | "unchecked" | "noEmail" {
  if (!c.enrich) return "unchecked";
  return c.enrich.person?.email || c.enrich.inbox || c.enrich.emails.length ? "email" : "noEmail";
}

function CompanyTable({
  companies,
  enriching,
  disabled,
  onEnrich,
  onCredits,
}: {
  companies: JobCompany[];
  enriching: Set<string>;
  disabled: boolean;
  onEnrich: (c: JobCompany) => void;
  onCredits: (c: JobCompany) => void;
}) {
  const enrichButton = (c: JobCompany) =>
    c.label === "Job board" ? (
      <span className="text-xs text-muted-foreground" title="Job boards are not the employer — never enriched">
        Not enriched
      </span>
    ) : (
      <Button
        size="sm"
        variant={c.enrich ? "ghost" : "outline"}
        onClick={() => onEnrich(c)}
        disabled={disabled || enriching.has(c.id)}
        title={c.label === "Big brand" ? "Big brands are skipped by default — this enriches it anyway" : undefined}
      >
        {enriching.has(c.id) ? <Loader2 className="animate-spin" /> : <Sparkles />}
        {c.enrich ? "Again" : "Enrich"}
      </Button>
    );
  const button = (c: JobCompany) => (
    <div className="flex flex-col items-end gap-1">
      {enrichButton(c)}
      {emailState(c) === "noEmail" && c.label !== "Job board" && (
        <Button size="sm" variant="ghost" onClick={() => onCredits(c)} disabled={disabled || enriching.has(c.id)} title="Hunter / Snov.io — asks before using credits">
          Use credits
        </Button>
      )}
    </div>
  );
  return (
    <>
      {/* Desktop */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[1000px] text-sm">
          <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-3 font-medium">Company</th>
              <th className="px-3 py-3 font-medium">Tier</th>
              <th className="px-3 py-3 text-right font-medium">Score</th>
              <th className="px-3 py-3 font-medium">Top job</th>
              <th className="px-3 py-3 font-medium">Contact</th>
              <th className="px-3 py-3 font-medium">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {companies.map((c) => (
              <tr key={c.id} className="align-top transition-colors hover:bg-muted/30">
                <td className="max-w-[220px] px-3 py-3">
                  <p className="font-medium">{c.name}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                    <Badge variant={LABEL_VARIANT[c.label]} title={c.labelReason}>
                      {c.label}
                    </Badge>
                    <CompanyBadges c={c} />
                    {c.otherRoles > 0 && (
                      <span>
                        +{c.otherRoles} more role{c.otherRoles === 1 ? "" : "s"}
                      </span>
                    )}
                  </p>
                  {(c.enrich ? c.enrich.website : c.topJob.employerWebsite) && (
                    <a
                      href={c.enrich ? c.enrich.website : c.topJob.employerWebsite}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 inline-flex items-center gap-1 text-xs text-link hover:underline"
                    >
                      <Globe className="size-3" /> website
                    </a>
                  )}
                </td>
                <td className="px-3 py-3">
                  <Badge variant={TIER_VARIANT[c.tier]}>{c.tier}</Badge>
                </td>
                <td className="px-3 py-3 text-right">
                  <ScoreChip score={c.score} />
                </td>
                <td className="max-w-[320px] px-3 py-3">
                  <JobLine c={c} />
                </td>
                <td className="max-w-[280px] px-3 py-3">
                  <ContactCell c={c} />
                </td>
                <td className="px-3 py-3 text-right">{button(c)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* Mobile */}
      <ul className="divide-y md:hidden">
        {companies.map((c) => (
          <li key={c.id} className="space-y-2 p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-medium">{c.name}</p>
                <p className="mt-1 flex flex-wrap gap-1.5">
                  <Badge variant={TIER_VARIANT[c.tier]}>{c.tier}</Badge>
                  {c.label !== c.tier && (
                    <Badge variant={LABEL_VARIANT[c.label]} title={c.labelReason}>
                      {c.label}
                    </Badge>
                  )}
                  <CompanyBadges c={c} />
                  <ScoreChip score={c.score} />
                </p>
              </div>
              {button(c)}
            </div>
            <JobLine c={c} />
            <ContactCell c={c} />
          </li>
        ))}
      </ul>
    </>
  );
}

function JobLine({ c }: { c: JobCompany }) {
  const j = c.topJob;
  return (
    <div className="space-y-1">
      {j.applyLink ? (
        <a href={j.applyLink} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-link hover:underline">
          {j.title} <ExternalLink className="size-3" />
        </a>
      ) : (
        <p className="font-medium">{j.title}</p>
      )}
      <p className="text-xs text-muted-foreground">
        {[
          j.city ?? (j.isRemote ? "Remote" : j.location),
          WORK_SETUP_LABEL[j.workSetup],
          j.employmentType,
          salaryLabel(j),
          j.postedAt ? formatMyDate(Date.parse(j.postedAt)) : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
    </div>
  );
}

function ScoreChip({ score }: { score: number }) {
  const tone = score >= 70 ? "bg-success/12 text-success" : score >= 45 ? "bg-brand-accent/15 text-link" : "bg-muted text-muted-foreground";
  return (
    <span className={cn("inline-flex min-w-9 justify-center rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums", tone)} title="Job score (0–100)">
      {score}
    </span>
  );
}

function JobsTable({ run }: { run: JobRun }) {
  const jobs = [...run.postings].sort((a, b) => b.score - a.score);
  if (!jobs.length) return <EmptyCard text="No jobs kept yet." />;
  return (
    <Card>
      <CardContent className="overflow-x-auto p-0">
        <table className="w-full min-w-[820px] text-sm">
          <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-3 font-medium">Job</th>
              <th className="px-3 py-3 font-medium">Company</th>
              <th className="px-3 py-3 font-medium">Where</th>
              <th className="px-3 py-3 font-medium">Type</th>
              <th className="px-3 py-3 text-right font-medium">RM / month</th>
              <th className="px-3 py-3 text-right font-medium">Score</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {jobs.map((j) => (
              <tr key={j.jobId} className="align-top">
                <td className="max-w-[300px] px-3 py-2.5">
                  {j.applyLink ? (
                    <a href={j.applyLink} target="_blank" rel="noopener noreferrer" className="text-link hover:underline">
                      {j.title}
                    </a>
                  ) : (
                    j.title
                  )}
                  <p className="text-xs text-muted-foreground">{j.publisher}</p>
                </td>
                <td className="px-3 py-2.5">{j.employer}</td>
                <td className="px-3 py-2.5 text-muted-foreground">
                  {j.city ?? (j.isRemote ? "Remote" : j.location)} · {WORK_SETUP_LABEL[j.workSetup]}
                </td>
                <td className="px-3 py-2.5 text-muted-foreground">{j.employmentType ?? "—"}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">
                  {j.salaryMin && j.salaryMax && j.salaryMin !== j.salaryMax
                    ? `${j.salaryMin.toLocaleString("en-MY")}–${j.salaryMax.toLocaleString("en-MY")}`
                    : j.salaryMonthly
                      ? j.salaryMonthly.toLocaleString("en-MY")
                      : "—"}
                </td>
                <td className="px-3 py-2.5 text-right">
                  <ScoreChip score={j.score} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

function FilteredTable({ run }: { run: JobRun }) {
  if (!run.filtered.length) return <EmptyCard text="Nothing filtered out." />;
  return (
    <Card>
      <CardContent className="overflow-x-auto p-0">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-3 font-medium">Job</th>
              <th className="px-3 py-3 font-medium">Company</th>
              <th className="px-3 py-3 font-medium">Reason</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {run.filtered.map((f) => (
              <tr key={f.jobId} className="align-top">
                <td className="max-w-[280px] px-3 py-2.5">
                  {f.title}
                  {f.location && <p className="text-xs text-muted-foreground">{f.location}</p>}
                </td>
                <td className="px-3 py-2.5">{f.employer}</td>
                <td className="px-3 py-2.5 text-warning">{f.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

function EmptyCard({ text }: { text: string }) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-2 p-10 text-sm text-muted-foreground">
        <Users className="size-6" aria-hidden /> {text}
      </CardContent>
    </Card>
  );
}

function ReprocessCard({ s }: { s: NonNullable<JobRun["lastReprocess"]> }) {
  const tiers = TIER_ORDER.filter((t) => (s.before.tiers[t] ?? 0) > 0 || (s.after.tiers[t] ?? 0) > 0);
  const filtered = Object.entries(s.newlyFiltered).sort((a, b) => b[1] - a[1]);
  return (
    <details className="mb-4 rounded-2xl border bg-card p-4 text-sm" open>
      <summary className="cursor-pointer select-none font-medium">
        Last re-process · {formatMyDate(s.at)} — {s.changed} compan
        {s.changed === 1 ? "y" : "ies"} changed, {s.removed} removed
        {s.added ? `, ${s.added} added` : ""} · {s.responses ? `${s.responses} saved responses` : "from stored jobs"} · no requests used
      </summary>
      <div className="mt-3 grid gap-4 md:grid-cols-3">
        <div>
          <p className="mb-1 text-xs font-medium text-muted-foreground">Tiers (before → after)</p>
          <ul className="space-y-0.5 tabular-nums">
            {tiers.map((t) => (
              <li key={t} className="flex justify-between gap-3">
                <span>{t}</span>
                <span>
                  {s.before.tiers[t] ?? 0} → <span className="font-medium">{s.after.tiers[t] ?? 0}</span>
                </span>
              </li>
            ))}
            <li className="flex justify-between gap-3 border-t pt-0.5">
              <span>Companies</span>
              <span>
                {s.before.companies} → <span className="font-medium">{s.after.companies}</span>
              </span>
            </li>
            <li className="flex justify-between gap-3">
              <span>Jobs kept</span>
              <span>
                {s.before.kept} → <span className="font-medium">{s.after.kept}</span>
              </span>
            </li>
          </ul>
        </div>
        <div>
          <p className="mb-1 text-xs font-medium text-muted-foreground">Newly filtered out</p>
          {filtered.length ? (
            <ul className="space-y-0.5 tabular-nums">
              {filtered.map(([r, n]) => (
                <li key={r} className="flex justify-between gap-3">
                  <span className="truncate">{r}</span>
                  <span>{n}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">None</p>
          )}
        </div>
        <div>
          <p className="mb-1 text-xs font-medium text-muted-foreground">Examples</p>
          {s.examples.length ? (
            <ul className="list-disc space-y-0.5 pl-4 text-xs">
              {s.examples.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No changes</p>
          )}
        </div>
      </div>
    </details>
  );
}
