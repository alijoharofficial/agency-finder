"use client";
import { Building2, Gauge, History, MailCheck, Plus, Radar, Search } from "lucide-react";
import Link from "next/link";
import { AnimatedNumber } from "@/components/animated-number";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { DemoBanner } from "@/components/runs/demo-banner";
import { RunRow } from "@/components/runs/run-list";
import { Stagger, StaggerItem } from "@/components/stagger";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { StatusResponse } from "@/lib/api-types";
import { useApi } from "@/lib/client";
import { cn } from "@/lib/utils";

function StatCard({
  label,
  value,
  icon: Icon,
  hint,
  tone = "accent",
  children,
}: {
  label: string;
  value: number;
  icon: typeof Building2;
  hint?: React.ReactNode;
  tone?: "accent" | "violet" | "success" | "brand";
  children?: React.ReactNode;
}) {
  const tones = {
    accent: "bg-brand-accent/12 text-link",
    violet: "bg-highlight/12 text-highlight",
    success: "bg-success/12 text-success",
    brand: "bg-primary/10 text-foreground",
  };
  return (
    <Card className="h-full transition-all hover:-translate-y-0.5 hover:shadow-lg">
      <CardContent className="flex h-full flex-col gap-3 p-5">
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium text-muted-foreground">{label}</p>
          <span className={cn("grid size-9 place-items-center rounded-xl", tones[tone])}>
            <Icon className="size-4.5" aria-hidden />
          </span>
        </div>
        <AnimatedNumber value={value} className="text-3xl font-semibold tracking-tight tabular-nums" />
        {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
        {children}
      </CardContent>
    </Card>
  );
}

export function AgencyOverview() {
  const { data, loading, error } = useApi<StatusResponse>("/api/status");

  return (
    <>
      <PageHeader
        title={
          <>
            Find agencies, <span className="text-gradient">export leads</span>
          </>
        }
        description="Search Google Places around any point in Malaysia, scan agency websites for emails, and download a clean list."
        actions={
          <Button asChild variant="accent" size="lg">
            <Link href="/agencies/new">
              <Plus /> New search
            </Link>
          </Button>
        }
      />

      {data?.demoMode && <DemoBanner />}
      {error && <p className="mb-6 rounded-xl border border-danger/30 bg-danger/8 p-4 text-sm text-danger">{error}</p>}

      {loading && !data ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-36 rounded-2xl" />
          ))}
          <Skeleton className="h-72 rounded-2xl sm:col-span-2 lg:col-span-3" />
          <Skeleton className="h-72 rounded-2xl" />
        </div>
      ) : data ? (
        <Stagger className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StaggerItem>
            <StatCard label="Agencies found" value={data.totals.agencies} icon={Building2} hint="Across all runs" />
          </StaggerItem>
          <StaggerItem>
            <StatCard
              label="With email"
              value={data.totals.withEmail}
              icon={MailCheck}
              tone="success"
              hint={
                data.totals.agencies
                  ? `${Math.round((data.totals.withEmail / data.totals.agencies) * 100)}% hit rate · ${data.totals.emails} emails`
                  : "Run a search to get started"
              }
            />
          </StaggerItem>
          <StaggerItem>
            <StatCard label="Runs done" value={data.totals.runs} icon={History} tone="violet" hint="Stored in history" />
          </StaggerItem>
          <StaggerItem>
            <UsageCard data={data} />
          </StaggerItem>

          <StaggerItem className="sm:col-span-2 lg:col-span-3">
            <Card className="h-full">
              <CardHeader className="flex-row items-center justify-between">
                <div>
                  <CardTitle>Recent runs</CardTitle>
                  <CardDescription>Open a run to see results, edit statuses and export.</CardDescription>
                </div>
                <Button asChild variant="ghost" size="sm">
                  <Link href="/agencies/history">View all</Link>
                </Button>
              </CardHeader>
              <CardContent>
                {data.recentRuns.length ? (
                  <ul className="space-y-2">
                    {data.recentRuns.map((r, i) => (
                      <RunRow key={r.id} run={r} index={i} />
                    ))}
                  </ul>
                ) : (
                  <EmptyState
                    icon={Radar}
                    title="No runs yet"
                    description="Start your first search — pick a centre point, a radius and some keywords."
                    action={
                      <Button asChild>
                        <Link href="/agencies/new">
                          <Search /> Start a search
                        </Link>
                      </Button>
                    }
                  />
                )}
              </CardContent>
            </Card>
          </StaggerItem>

          <StaggerItem>
            <Card className="relative h-full overflow-hidden bg-brand text-white dark:bg-card">
              <div aria-hidden className="absolute -right-16 -top-16 size-56 rounded-full bg-brand-accent/30 blur-3xl" />
              <div aria-hidden className="absolute -bottom-20 -left-10 size-56 rounded-full bg-brand-accent-2/30 blur-3xl" />
              <CardContent className="relative flex h-full flex-col gap-4 p-6">
                <Radar className="size-8 text-brand-accent" aria-hidden />
                <div>
                  <h2 className="text-lg font-semibold text-white dark:text-foreground">Ready for a new search?</h2>
                  <p className="mt-1 text-sm text-white/75 dark:text-muted-foreground">
                    Default: 10 miles around KL city centre with 8 agency keywords. You&apos;ll see the cost before anything runs.
                  </p>
                </div>
                <Button asChild variant="accent" className="mt-auto">
                  <Link href="/agencies/new">
                    <Plus /> New search
                  </Link>
                </Button>
              </CardContent>
            </Card>
          </StaggerItem>
        </Stagger>
      ) : null}
    </>
  );
}

function UsageCard({ data }: { data: StatusResponse }) {
  const q = data.quota;
  const pctCap = Math.min(100, (q.usedThisMonth / Math.max(1, q.maxPerMonth)) * 100);
  const freeMark = Math.min(100, (q.freeMonthly / Math.max(q.maxPerMonth, q.freeMonthly)) * 100);
  return (
    <StatCard
      label="Requests this month"
      value={q.usedThisMonth}
      icon={Gauge}
      tone="brand"
      hint={
        <>
          of {q.maxPerMonth} cap · {q.freeMonthly} free tier · {q.month}
        </>
      }
    >
      <div className="relative h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
        <div
          className={cn("h-full rounded-full transition-all", pctCap > 90 ? "bg-danger" : pctCap > 70 ? "bg-warning" : "bg-gradient-to-r from-brand-accent to-brand-accent-2")}
          style={{ width: `${pctCap}%` }}
        />
        {freeMark < 100 && <div className="absolute inset-y-0 w-0.5 bg-foreground/40" style={{ left: `${freeMark}%` }} />}
      </div>
    </StatCard>
  );
}
