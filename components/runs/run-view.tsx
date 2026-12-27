"use client";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  Building2,
  Check,
  CircleStop,
  Globe,
  Grid3x3,
  Loader2,
  MailCheck,
  MailSearch,
  Play,
  Search,
  Sparkles,
  Gauge,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AnimatedNumber } from "@/components/animated-number";
import { RadiusMap } from "@/components/map/radius-map";
import { PageHeader } from "@/components/page-header";
import { ResultsTable } from "@/components/results/results-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import type { RunDetailResponse, StepResponse } from "@/lib/api-types";
import { apiFetch } from "@/lib/client";
import { milesToKm } from "@/lib/places/geo";
import type { Agency, JobKind, JobStatus, LeadStatus, RunSummary, Stage } from "@/lib/types";
import { STAGE_LABEL, STAGES } from "@/lib/types";
import { cn, formatDate } from "@/lib/utils";
import { EnrichPanel, JobsPanel } from "./jobs-panel";
import { RunStatusBadge } from "./run-status-badge";

const STAGE_ICON: Record<Stage, typeof Grid3x3> = {
  grid: Grid3x3,
  searching: Search,
  cleaning: Sparkles,
  scanning: Globe,
  checking: MailSearch,
  done: Check,
};

function progressPct(run: RunSummary): number {
  if (run.stage === "done") return 100;
  const p = run.progress;
  const frac = (a: number, b: number) => (b > 0 ? Math.min(1, a / b) : 0);
  switch (run.stage) {
    case "grid":
      return 2;
    case "searching":
      return 4 + 56 * frac(p.tasksDone, p.tasksTotal);
    case "cleaning":
      return 62;
    case "scanning":
      return 65 + 27 * frac(p.scanDone, p.scanTotal);
    case "checking":
      return 93 + 6 * frac(p.mxDone, p.mxTotal);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function capText(run: RunSummary): string {
  const kept = "Results found so far were kept and processed.";
  switch (run.capHit) {
    case "run":
      return `MAX_REQUESTS_PER_RUN was reached, so searching stopped early. ${kept}`;
    case "month":
      return `MAX_REQUESTS_PER_MONTH was reached, so searching stopped early. ${kept}`;
    case "google":
      return `Google's own quota was exceeded (HTTP 429${run.capMessage ? `: ${run.capMessage.replace(/^Places API error 429:\s*/, "")}` : ""}). Searching stopped without retrying. ${kept}`;
    case "auth":
      return `${run.capMessage ?? "Google rejected the API key"}. ${kept}`;
    default:
      return "";
  }
}
const MAX_RETRIES = 3;

export function RunView({ id }: { id: string }) {
  const [run, setRun] = useState<RunSummary | null>(null);
  const [places, setPlaces] = useState<Map<string, Agency>>(new Map());
  const [statuses, setStatuses] = useState<Record<string, LeadStatus>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [stopping, setStopping] = useState(false);
  const genRef = useRef(0);
  const mountedRef = useRef(true);
  const loopingRef = useRef(false);
  const [clientLog, setClientLog] = useState<RunSummary["log"]>([]);
  const addClientLog = useCallback((msg: string, level: "info" | "warn" | "error") => {
    setClientLog((l) => [...l.slice(-30), { at: Date.now(), msg, level }]);
  }, []);
  const prevStage = useRef<Stage | null>(null);
  const prevJob = useRef<JobStatus | undefined>(undefined);
  const [starting, setStarting] = useState<JobKind | null>(null);

  // Load the run, then its places page by page (big runs never travel in one response).
  const load = useCallback(async () => {
    try {
      let d = await apiFetch<RunDetailResponse>(`/api/runs/${id}?offset=0`);
      if (!mountedRef.current) return;
      setRun(d.run);
      setPlaces(new Map(d.places.map((p) => [p.placeId, p])));
      setStatuses(d.statuses);
      prevStage.current = d.run.stage;
      prevJob.current = d.run.job?.status;
      while (d.nextOffset !== null && mountedRef.current) {
        d = await apiFetch<RunDetailResponse>(`/api/runs/${id}?offset=${d.nextOffset}`);
        const page = d;
        setPlaces((prev) => {
          const next = new Map(prev);
          for (const p of page.places) if (!next.has(p.placeId)) next.set(p.placeId, p);
          return next;
        });
        setStatuses((s) => ({ ...page.statuses, ...s }));
      }
    } catch (e) {
      if (mountedRef.current) setLoadError((e as Error).message);
    }
  }, [id]);

  // The browser drives the run: one short batch per request, so it resumes after a refresh.
  // Each loop gets a generation token; starting a new loop (or unmounting) retires the old one.
  const drive = useCallback(async () => {
    const gen = ++genRef.current;
    const alive = () => mountedRef.current && genRef.current === gen;
    loopingRef.current = true;
    let failures = 0;
    try {
      while (alive()) {
        let res: StepResponse;
        try {
          res = await apiFetch<StepResponse>(`/api/runs/${id}/step`, { method: "POST", noRedirect: true });
          failures = 0;
        } catch (e) {
          if (!alive()) break;
          failures++;
          const msg = (e as Error).message;
          if (failures > MAX_RETRIES) {
            addClientLog(`Batch failed: ${msg} Paused after ${MAX_RETRIES} retries — press Resume to try again.`, "error");
            toast.error(`Run paused: ${msg}`, { id: "batch-error", description: undefined });
            setPaused(true);
            break;
          }
          const wait = 1000 * 2 ** (failures - 1);
          addClientLog(`Batch failed: ${msg} Retrying in ${wait / 1000}s (${failures}/${MAX_RETRIES}).`, "warn");
          toast.error(`Batch failed: ${msg}`, { id: "batch-error", description: `Retry ${failures} of ${MAX_RETRIES} in ${wait / 1000}s` });
          await sleep(wait);
          continue;
        }
        if (!alive()) break;
        setRun(res.run);
        if (res.replace) {
          setPlaces(new Map(res.places.map((p) => [p.placeId, p])));
        } else if (res.places.length || res.removed?.length) {
          setPlaces((prev) => {
            const next = new Map(prev);
            for (const p of res.places) next.set(p.placeId, p);
            for (const r of res.removed ?? []) next.delete(r);
            return next;
          });
        }
        if (prevStage.current !== res.run.stage) {
          if (res.run.capHit && res.run.stage === "cleaning") toast.warning(capText(res.run));
          if (res.run.stage === "done") {
            if (res.run.status === "error") toast.error(res.run.error ?? "Run failed");
            else toast.success(`Done — ${res.run.counts.kept} agencies, ${res.run.counts.withEmail} with email`);
          }
          prevStage.current = res.run.stage;
        }
        const job = res.run.job;
        if (job && prevJob.current === "running" && job.status !== "running") {
          const what = job.kind === "scan" ? "Email scan" : "Enrichment";
          if (job.status === "done") {
            toast.success(
              job.kind === "scan"
                ? `${what} done — ${job.stats.sitesWithEmail} of ${job.stats.processed} sites had an email`
                : `${what} done — ${job.stats.decisionMakers} decision-makers, ${job.stats.verified} verified`,
            );
          } else if (job.status === "error") toast.error(`${what} failed: ${job.error ?? "unknown error"}`);
        }
        prevJob.current = job?.status;
        if (res.run.status !== "running" && job?.status !== "running") break;
        if (res.busy) await sleep(1500);
      }
    } finally {
      if (genRef.current === gen) loopingRef.current = false;
    }
  }, [id, addClientLog]);

  useEffect(() => {
    mountedRef.current = true;
    const gens = genRef;
    void Promise.resolve().then(load); // async: state is set from the response, not synchronously
    return () => {
      mountedRef.current = false;
      gens.current++; // retire any running loop
      loopingRef.current = false;
    };
  }, [load]);

  // Auto-start as soon as an unfinished run (or a follow-up job) is loaded — new runs land here
  // straight after creation. "Resume" is only needed after a real pause.
  const running = run?.status === "running";
  const jobRunning = run?.job?.status === "running";
  const active = running || jobRunning;
  useEffect(() => {
    if (active && !paused && !loopingRef.current) void drive();
  }, [active, paused, drive]);

  const startJob = useCallback(
    async (kind: JobKind, limit?: number) => {
      setStarting(kind);
      try {
        const { run: r } = await apiFetch<{ run: RunSummary }>(`/api/runs/${id}/jobs`, {
          method: "POST",
          body: JSON.stringify({ kind, limit }),
          noRedirect: true,
        });
        prevJob.current = r.job?.status;
        setPaused(false);
        setRun(r);
        toast.success(kind === "scan" ? "Email scan started" : "Enrichment started");
      } catch (e) {
        const msg = (e as Error).message;
        addClientLog(`Couldn't start ${kind === "scan" ? "the email scan" : "enrichment"}: ${msg}`, "error");
        toast.error(msg);
      } finally {
        setStarting(null);
      }
    },
    [id, addClientLog],
  );

  async function stop() {
    setStopping(true);
    genRef.current++; // stop the batch loop
    loopingRef.current = false;
    try {
      const { run: r } = await apiFetch<{ run: RunSummary }>(`/api/runs/${id}/stop`, { method: "POST" });
      setRun(r);
      toast.success(jobRunning ? "Stopped — everything processed so far is kept" : "Run stopped — results so far are kept");
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setStopping(false);
    }
  }

  const onStatusChange = useCallback(async (placeId: string, status: LeadStatus) => {
    let previous: LeadStatus | undefined;
    setStatuses((s) => {
      previous = s[placeId];
      return { ...s, [placeId]: status };
    });
    try {
      await apiFetch(`/api/leads/${encodeURIComponent(placeId)}/status`, { method: "PATCH", body: JSON.stringify({ status }) });
    } catch (e) {
      setStatuses((s) => ({ ...s, [placeId]: previous ?? "new" }));
      toast.error(`Couldn't save status: ${(e as Error).message}`);
    }
  }, []);

  const list = useMemo(() => [...places.values()], [places]);
  const peopleCount = useMemo(() => list.reduce((n, p) => n + (p.people?.length ?? 0), 0), [list]);
  const eligible = useMemo(() => list.filter((p) => !p.dm || (p.dm.status !== "verified" && p.dm.status !== "likely")).length, [list]);
  const points = useMemo(
    () => list.map((p) => ({ id: p.placeId, lat: p.lat, lng: p.lng, label: p.name, hasEmail: p.emails.length > 0 })),
    [list],
  );

  if (loadError) {
    return (
      <Card className="p-8 text-center">
        <AlertTriangle className="mx-auto size-8 text-danger" />
        <p className="mt-3 font-medium">{loadError}</p>
        <Button asChild variant="outline" className="mt-4">
          <Link href="/agencies/history">Back to history</Link>
        </Button>
      </Card>
    );
  }

  if (!run) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-40 rounded-2xl" />
        <Skeleton className="h-96 rounded-2xl" />
      </div>
    );
  }

  const pct = progressPct(run);
  const currentIdx = STAGES.indexOf(run.stage);
  const p = run.params;

  return (
    <div className="space-y-5">
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            Run <span className="font-mono text-xl text-muted-foreground">{run.id.slice(0, 8)}</span>
            <RunStatusBadge run={run} />
            {run.demo && <Badge variant="violet">Demo data</Badge>}
          </span>
        }
        description={`${formatDate(run.createdAt)} · ${p.radiusMiles} mi around ${p.center.lat.toFixed(4)}, ${p.center.lng.toFixed(4)} · ${p.keywords.length} keywords`}
        actions={
          active ? (
            <>
              {paused && (
                <Button
                  onClick={() => {
                    addClientLog("Resumed by user.", "info");
                    setPaused(false);
                  }}
                >
                  <Play /> Resume
                </Button>
              )}
              <Button variant="outline" onClick={stop} disabled={stopping}>
                {stopping ? <Loader2 className="animate-spin" /> : <CircleStop />} Stop
              </Button>
            </>
          ) : (
            <Button asChild variant="outline">
              <Link href="/agencies/new">New search</Link>
            </Button>
          )
        }
      />

      {/* Progress */}
      <Card>
        <CardContent className="space-y-6 p-5 sm:p-6">
          <ol className="grid grid-cols-3 gap-y-4 sm:grid-cols-6" aria-label="Run stages">
            {STAGES.map((s, i) => {
              const Icon = STAGE_ICON[s];
              const done = i < currentIdx || run.stage === "done";
              const active = i === currentIdx && run.stage !== "done";
              return (
                <li key={s} className="relative flex flex-col items-center gap-2 text-center" aria-current={active ? "step" : undefined}>
                  {i > 0 && (
                    <span aria-hidden className="absolute right-1/2 top-5 -z-0 hidden h-0.5 w-full -translate-y-1/2 bg-muted sm:block">
                      <motion.span className="block h-full bg-gradient-to-r from-brand-accent to-brand-accent-2" initial={false} animate={{ width: i <= currentIdx ? "100%" : "0%" }} transition={{ duration: 0.6 }} />
                    </span>
                  )}
                  <motion.span
                    className={cn(
                      "relative z-10 grid size-10 place-items-center rounded-full border-2 bg-card transition-colors",
                      done && "border-transparent bg-gradient-to-br from-brand-accent to-brand-accent-2 text-white",
                      active && "border-brand-accent text-link",
                      !done && !active && "text-muted-foreground",
                    )}
                    animate={active ? { scale: [1, 1.08, 1] } : { scale: 1 }}
                    transition={active ? { repeat: Infinity, duration: 1.6 } : undefined}
                  >
                    {active ? <Loader2 className="size-4 animate-spin" /> : <Icon className="size-4" />}
                    {active && <span className="absolute inset-0 animate-ping rounded-full border-2 border-brand-accent/40" aria-hidden />}
                  </motion.span>
                  <span className={cn("text-xs font-medium", active ? "text-foreground" : "text-muted-foreground")}>{STAGE_LABEL[s]}</span>
                </li>
              );
            })}
          </ol>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium">{run.status === "running" ? `${STAGE_LABEL[run.stage]}…` : run.status === "error" ? "Failed" : run.status === "stopped" ? "Stopped" : "Complete"}</span>
              <span className="tabular-nums text-muted-foreground">{Math.round(pct)}%</span>
            </div>
            <Progress value={pct} active={running && !paused} label="Run progress" />
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <Counter icon={Search} label="Searches" value={run.progress.tasksDone} total={run.progress.tasksTotal} />
            <Counter icon={Building2} label="Agencies kept" value={run.counts.kept} sub={`${run.counts.raw} raw results`} />
            <Counter icon={Globe} label="Sites scanned" value={run.counts.scanned} total={run.counts.withWebsite || run.progress.scanTotal} />
            <Counter icon={MailCheck} label="With email" value={run.counts.withEmail} sub={`${run.counts.emails} emails`} tone="success" />
            <Counter icon={Gauge} label="API requests" value={run.requestsUsed} sub={run.demo ? "demo — none used" : `of ≤ ${run.requestsPlanned} planned`} />
          </div>

          <AnimatePresence>
            {run.capHit && (
              <motion.p initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} className="flex gap-2 rounded-xl bg-warning/10 p-3 text-sm text-warning" role="status">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                {capText(run)}
              </motion.p>
            )}
            {run.error && (
              <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex gap-2 rounded-xl bg-danger/10 p-3 text-sm text-danger" role="alert">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {run.error}
              </motion.p>
            )}
          </AnimatePresence>
        </CardContent>
      </Card>

      {run.status !== "running" && (
        <JobsPanel run={run} starting={starting} paused={paused} onStart={startJob} peopleCount={peopleCount}>
          <EnrichPanel run={run} eligible={eligible} starting={starting} paused={paused} onStart={startJob} />
        </JobsPanel>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="overflow-hidden lg:col-span-2">
          <div className="h-72">
            <RadiusMap center={p.center} radiusKm={milesToKm(p.radiusMiles)} points={points} className="h-full w-full" />
          </div>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Activity</CardTitle>
          </CardHeader>
          <CardContent>
            <ol className="max-h-56 space-y-2 overflow-y-auto pr-1 text-sm" aria-live="polite">
              {[...run.log, ...clientLog].sort((a, b) => a.at - b.at).reverse().slice(0, 14).map((l, i) => (
                <motion.li key={`${l.at}-${i}`} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} className="flex gap-2">
                  <span className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", l.level === "error" ? "bg-danger" : l.level === "warn" ? "bg-warning" : "bg-brand-accent")} />
                  <span>
                    <span className="mr-1.5 text-xs tabular-nums text-muted-foreground">{new Date(l.at).toLocaleTimeString("en-MY", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span>
                    {l.msg}
                  </span>
                </motion.li>
              ))}
            </ol>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Results</CardTitle>
        </CardHeader>
        <CardContent>
          <ResultsTable runId={run.id} places={list} statuses={statuses} onStatusChange={onStatusChange} live={running} scanning={running || (jobRunning && run.job?.kind === "scan")} />
        </CardContent>
      </Card>
    </div>
  );
}

function Counter({
  icon: Icon,
  label,
  value,
  total,
  sub,
  tone,
}: {
  icon: typeof Search;
  label: string;
  value: number;
  total?: number;
  sub?: string;
  tone?: "success";
}) {
  return (
    <div className="rounded-xl border bg-muted/30 p-3 transition-colors hover:bg-muted/60">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className="size-3.5" aria-hidden /> {label}
      </p>
      <p className={cn("mt-1 text-xl font-semibold tabular-nums", tone === "success" && "text-success")}>
        <AnimatedNumber value={value} />
        {total !== undefined && <span className="text-sm font-normal text-muted-foreground"> / {total}</span>}
      </p>
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}
