"use client";
import { motion } from "framer-motion";
import { Globe, Loader2, MailSearch, Users } from "lucide-react";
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
  children,
}: {
  run: RunSummary;
  starting: JobKind | null;
  paused: boolean;
  onStart: (kind: JobKind, limit?: number) => void;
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
            <Stat icon={Users} label="Named people" value={scanJob?.stats.peopleFound ?? 0} />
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
