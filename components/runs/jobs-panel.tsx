"use client";
import { motion } from "framer-motion";
import { BadgeCheck, Coins, Globe, Loader2, MailQuestion, MailSearch, Sparkles, UserSearch, Users } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { CreditsResponse, ProviderStateInfo } from "@/lib/api-types";
import { useApi } from "@/lib/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { AnimatedNumber } from "@/components/animated-number";
import type { JobKind, RunSummary } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Follow-up tools on a finished run: website email scan (and decision-maker enrichment). */
export function JobsPanel({
  run,
  starting,
  paused,
  onStart,
  peopleCount,
  children,
}: {
  run: RunSummary;
  starting: JobKind | null;
  paused: boolean;
  onStart: (kind: JobKind, limit?: number) => void;
  /** Named people found on websites across this run's agencies. */
  peopleCount: number;
  children?: React.ReactNode;
}) {
  const job = run.job;
  const busy = run.status === "running" || job?.status === "running";
  const scanJob = job?.kind === "scan" ? job : undefined;
  const scanRunning = scanJob?.status === "running";
  const total = scanRunning ? scanJob.total : run.counts.withWebsite;
  const done = scanRunning ? scanJob.done : Math.min(run.counts.scanned, run.counts.withWebsite);
  const pct = total ? (100 * done) / total : 0;

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Globe className="size-4 text-link" /> Website email scan
              </CardTitle>
              <CardDescription className="mt-1">
                Checks each agency&apos;s homepage, contact, about and team pages for emails and named people. Google is not called.
              </CardDescription>
            </div>
            <Button
              onClick={() => onStart("scan")}
              disabled={busy || starting !== null || run.counts.withWebsite === 0}
              className="shrink-0"
              title={run.status === "running" ? "Available when the search has finished" : undefined}
            >
              {starting === "scan" || scanRunning ? <Loader2 className="animate-spin" /> : <MailSearch />}
              {scanRunning ? "Scanning…" : run.counts.scanned > 0 ? "Scan emails again" : "Scan emails"}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">
                {scanRunning ? (paused ? "Paused" : "Scanning websites…") : scanJob?.status === "done" ? "Last scan complete" : "Sites scanned"}
              </span>
              <span className="tabular-nums">
                <AnimatedNumber value={done} /> / {total}
              </span>
            </div>
            <Progress value={pct} active={scanRunning && !paused} label="Website scan progress" />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Stat icon={Globe} label="Sites scanned" value={scanRunning ? scanJob.stats.processed : run.counts.scanned} />
            <Stat icon={MailSearch} label="Emails found" value={scanRunning ? scanJob.stats.emailsFound : run.counts.emails} tone="success" />
            <Stat icon={Users} label="Named people" value={peopleCount} />
          </div>
        </CardContent>
      </Card>
      {children}
    </div>
  );
}

export function Stat({ icon: Icon, label, value, tone }: { icon: typeof Globe; label: string; value: number | string; tone?: "success" }) {
  return (
    <motion.div layout className="rounded-xl border bg-muted/30 p-3">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className="size-3.5" aria-hidden /> {label}
      </p>
      <p className={cn("mt-1 text-lg font-semibold tabular-nums", tone === "success" && "text-success")}>
        {typeof value === "number" ? <AnimatedNumber value={value} /> : value}
      </p>
    </motion.div>
  );
}

const PROVIDER_LABEL: Record<ProviderStateInfo["provider"], string> = { hunter: "Hunter", snov: "Snov", serper: "Serper" };

/** "Enrich decision-makers": top-N preview with credits left, live counters. */
export function EnrichPanel({
  run,
  eligible,
  starting,
  paused,
  onStart,
}: {
  run: RunSummary;
  eligible: number;
  starting: JobKind | null;
  paused: boolean;
  onStart: (kind: JobKind, limit?: number) => void;
}) {
  const [limit, setLimit] = useState(25);
  const job = run.job?.kind === "enrich" ? run.job : undefined;
  const runningJob = job?.status === "running";
  const busy = run.status === "running" || run.job?.status === "running";
  const { data, reload } = useApi<CreditsResponse>("/api/enrich/credits");
  const lastStatus = useRef(job?.status);
  useEffect(() => {
    if (lastStatus.current === "running" && job?.status !== "running") void reload();
    lastStatus.current = job?.status;
  }, [job?.status, reload]);

  const n = Math.min(limit, eligible);
  const credits = data?.providers
    .map((p) =>
      `${PROVIDER_LABEL[p.provider]} ${!p.configured ? "—" : p.unavailable ? "unavailable" : p.left}`,
    )
    .join(" · ");
  const s = job?.stats;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <UserSearch className="size-4 text-link" /> Decision-makers
        </CardTitle>
        <CardDescription className="mt-1">
          Finds the founder / CEO / director and their work email: website first, then Serper, Hunter and Snov.io free tiers, then pattern guesses.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="enrich-n" className="text-xs text-muted-foreground">
              Top agencies by lead score
            </Label>
            <Input
              id="enrich-n"
              type="number"
              min={1}
              max={500}
              value={limit}
              onChange={(e) => setLimit(Math.max(1, Math.min(500, Number(e.target.value) || 1)))}
              className="h-9 w-24"
              disabled={busy}
            />
          </div>
          <Button onClick={() => onStart("enrich", limit)} disabled={busy || starting !== null || n === 0}>
            {starting === "enrich" || runningJob ? <Loader2 className="animate-spin" /> : <Sparkles />}
            {runningJob ? "Enriching…" : "Enrich decision-makers"}
          </Button>
        </div>
        <p className="rounded-xl bg-muted/40 px-3 py-2 text-xs text-muted-foreground" aria-live="polite">
          Will process top <strong className="text-foreground">{n}</strong> agencies · credits left: {credits ?? "loading…"}
          {data && !data.persistent && <span className="text-warning"> · ledger not persistent without Upstash Redis</span>}
        </p>
        {job && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">
                {runningJob ? (paused ? "Paused" : "Enriching…") : job.status === "done" ? "Last enrichment complete" : `Enrichment ${job.status}`}
              </span>
              <span className="tabular-nums">
                <AnimatedNumber value={job.done} /> / {job.total}
              </span>
            </div>
            <Progress value={job.total ? (100 * job.done) / job.total : 0} active={runningJob && !paused} label="Enrichment progress" />
          </div>
        )}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat icon={Users} label="Decision-makers" value={s?.decisionMakers ?? 0} />
          <Stat icon={BadgeCheck} label="Verified" value={s?.verified ?? 0} tone="success" />
          <Stat icon={MailQuestion} label="Likely / guess" value={`${s?.likely ?? 0} / ${s?.guesses ?? 0}`} />
          <Stat icon={Coins} label="Credits used" value={Object.values(s?.credits ?? {}).reduce((a, b) => a + (b ?? 0), 0)} />
        </div>
      </CardContent>
    </Card>
  );
}
