"use client";
import { motion } from "framer-motion";
import { AlertTriangle, ArrowRight, Briefcase, Building2, Check, Download, FileSpreadsheet, Home as HomeIcon, ListChecks, MailCheck, Pencil, Plus, Save, Send, Target, Users } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AnimatedNumber } from "@/components/animated-number";
import { LogoMark } from "@/components/layout/brand";
import { Stagger, StaggerItem } from "@/components/stagger";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import type { DashboardResponse, ExportEntryInfo, NextStepsByTool, UsageBar } from "@/lib/api-types";
import { apiFetch, useApi } from "@/lib/client";
import { cn } from "@/lib/utils";

const TZ = "Asia/Kuala_Lumpur";

export function formatMyDate(ts: number | null | undefined, withTime = false) {
  if (!ts) return "—";
  return new Intl.DateTimeFormat("en-MY", {
    timeZone: TZ,
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
  }).format(ts);
}

function Today() {
  // Rendered on the client only (Malaysia time) to avoid a server/client mismatch around midnight.
  const [now, setNow] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setNow(new Intl.DateTimeFormat("en-MY", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date())));
    return () => clearTimeout(t);
  }, []);
  return now ? <span>{now}</span> : <InlineSkeleton className="h-4 w-48" />;
}

/** Skeleton that is valid inside headings and paragraphs (a span, not a div). */
function InlineSkeleton({ className }: { className?: string }) {
  return <span aria-hidden className={cn("inline-block animate-pulse rounded-md bg-muted align-middle", className)} />;
}

export function Home() {
  const { data, error, reload } = useApi<DashboardResponse>("/api/dashboard");

  return (
    <>
      <header className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <motion.span initial={{ rotate: -20, scale: 0.8, opacity: 0 }} animate={{ rotate: 0, scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 220, damping: 16 }}>
            <LogoMark className="size-12" />
          </motion.span>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              Welcome back, {data ? data.name : <InlineSkeleton className="h-7 w-20" />}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              <Today /> · Malaysia time
            </p>
          </div>
        </div>
        <p className="max-w-xs text-sm text-muted-foreground sm:text-right">
          <span className="text-gradient font-medium">Find the right people to contact.</span>
        </p>
      </header>

      {error && <p className="mb-6 rounded-xl border border-danger/30 bg-danger/8 p-4 text-sm text-danger">{error}</p>}
      {data && data.errors.length > 0 && (
        <p className="mb-6 flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/8 p-4 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
          <span>
            Could not load: {data.errors.join(", ")}. Upstash may be down or slow — the numbers shown for these are not real. Try again in a minute, or check Settings → Test connection.
          </span>
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        {data ? (
          <Stagger className="contents">
            <StaggerItem>
              <ToolCard
                icon={Building2}
                title="Agency Finder"
                description="Marketing agencies near Kuala Lumpur and their decision makers."
                newHref="/agencies/new"
                openHref="/agencies"
                demo={data.demo.places}
                stats={[
                  { label: "Agencies saved", value: data.agencies.saved, icon: Building2 },
                  { label: "With email", value: data.agencies.withEmail, icon: MailCheck, tone: "success" },
                  { label: "Decision makers", value: data.agencies.decisionMakers, icon: Users },
                  { label: "Last run", text: formatMyDate(data.agencies.lastRunAt) },
                ]}
              />
            </StaggerItem>
            <StaggerItem>
              <ToolCard
                icon={Briefcase}
                title="Job Finder"
                description="Companies hiring for your skills, to pitch yourself as the resource."
                newHref="/jobs#new"
                openHref="/jobs"
                demo={data.demo.jsearch}
                stats={[
                  { label: "Companies found", value: data.jobs.companies, icon: Building2 },
                  { label: "Job A / Job B", text: `${data.jobs.jobA} / ${data.jobs.jobB}`, icon: Target, tone: "success" },
                  { label: "JSearch requests", text: data.jobs.jsearchState === "error" ? "Could not load" : `${data.jobs.jsearchUsed} of ${data.jobs.jsearchLimit}`, hint: data.jobs.jsearchState === "error" ? undefined : "this month" },
                  { label: "Last run", text: formatMyDate(data.jobs.lastRunAt) },
                ]}
              />
            </StaggerItem>
            <StaggerItem>
              <ToolCard
                icon={HomeIcon}
                title="Property Agent Finder"
                description="Real estate agents and small teams in the Phoenix area, Arizona."
                newHref="/property-agents#new"
                openHref="/property-agents"
                demo={data.demo.places}
                stats={[
                  { label: "Agents saved", value: data.property.saved, icon: Users },
                  { label: "With email", value: data.property.withEmail, icon: MailCheck, tone: "success" },
                  { label: "Ready to contact", value: data.property.ready, icon: Send },
                  { label: "Last run", text: formatMyDate(data.property.lastRunAt) },
                ]}
              />
            </StaggerItem>
          </Stagger>
        ) : (
          <>
            <Skeleton className="h-80 rounded-2xl" />
            <Skeleton className="h-80 rounded-2xl" />
            <Skeleton className="h-80 rounded-2xl" />
          </>
        )}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Free tier usage</CardTitle>
            <CardDescription>Counters stored in Upstash for this calendar month. Amber at 80 %; new searches are blocked at 95 %. Change limits in Settings.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {data
              ? data.usage.map((u, i) => <UsageRow key={u.service} u={u} index={i} />)
              : Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="space-y-2">
                    <Skeleton className="h-4 w-40" />
                    <Skeleton className="h-2.5 w-full rounded-full" />
                  </div>
                ))}
          </CardContent>
        </Card>
        {data ? <NextSteps steps={data.nextSteps} onSaved={reload} /> : <Skeleton className="h-72 rounded-2xl" />}
      </div>

      <Card className="mt-4">
        <CardHeader className="flex-row items-center justify-between gap-2">
          <div>
            <CardTitle>Recent exports</CardTitle>
            <CardDescription>The last 5 downloads from all three tools. Links rebuild the file from saved data.</CardDescription>
          </div>
          <Button asChild variant="ghost" size="sm">
            <Link href="/exports">View all</Link>
          </Button>
        </CardHeader>
        <CardContent>{data ? <ExportList items={data.exports} /> : <ExportListSkeleton />}</CardContent>
      </Card>
    </>
  );
}

interface ToolStat {
  label: string;
  value?: number;
  text?: string;
  hint?: string;
  icon?: typeof Building2;
  tone?: "success";
}

function ToolCard({
  icon: Icon,
  title,
  description,
  newHref,
  openHref,
  stats,
  demo,
}: {
  icon: typeof Building2;
  title: string;
  description: string;
  newHref: string;
  openHref: string;
  stats: ToolStat[];
  demo: boolean;
}) {
  return (
    <Card className="group relative h-full overflow-hidden transition-all hover:-translate-y-0.5 hover:shadow-xl hover:shadow-brand-accent/5">
      <div aria-hidden className="absolute -right-20 -top-20 size-56 rounded-full bg-brand-accent/10 blur-3xl transition-opacity group-hover:opacity-80" />
      <CardContent className="relative flex h-full flex-col gap-5 p-6">
        <div className="flex items-start gap-4">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-brand text-white shadow-lg shadow-brand-accent/20 dark:bg-brand-accent/10 dark:text-brand-accent dark:ring-1 dark:ring-brand-accent/30">
            <Icon className="size-6" aria-hidden />
          </span>
          <div className="min-w-0">
            <h2 className="flex flex-wrap items-center gap-2 text-xl font-semibold tracking-tight">
              {title} {demo && <Badge variant="outline">Demo data</Badge>}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">{description}</p>
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-3">
          {stats.map((s) => (
            <div key={s.label} className="rounded-xl border bg-muted/30 p-3">
              <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                {s.icon && <s.icon className="size-3.5" aria-hidden />} {s.label}
              </dt>
              <dd className={cn("mt-1 text-2xl font-semibold tabular-nums tracking-tight", s.tone === "success" && "text-success", s.text && s.text.length > 9 && "text-lg")}>
                {s.value !== undefined ? <AnimatedNumber value={s.value} /> : s.text}
                {s.hint && <span className="ml-1 text-xs font-normal text-muted-foreground">{s.hint}</span>}
              </dd>
            </div>
          ))}
        </dl>
        <div className="mt-auto flex flex-wrap gap-2">
          <Button asChild variant="accent">
            <Link href={newHref}>
              <Plus /> New search
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href={openHref}>
              Open <ArrowRight />
            </Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function UsageRow({ u, index }: { u: UsageBar; index: number }) {
  const shown = u.state === "ok";
  const tone = u.level === "block" ? "bg-danger" : u.level === "warn" ? "bg-warning" : "bg-gradient-to-r from-brand-accent to-brand-accent-2";
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
        <span className="flex items-center gap-2 font-medium">
          {u.service}
          {u.level === "warn" && <Badge variant="outline" className="border-warning/40 text-warning">80 %+</Badge>}
          {u.level === "block" && <Badge variant="outline" className="border-danger/40 text-danger">New searches blocked</Badge>}
        </span>
        <span className="tabular-nums text-muted-foreground">
          {u.state === "error" ? (
            <span className="text-danger">Could not load</span>
          ) : u.state === "untracked" ? (
            <span className="italic">Not tracked</span>
          ) : (
            <>
              <strong className="text-foreground">{u.used}</strong> used this month{u.limit ? <> of {u.limit} {u.unit}</> : null}
            </>
          )}
        </span>
      </div>
      <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={`${u.service} usage`} aria-valuemin={0} aria-valuemax={u.limit} aria-valuenow={shown ? u.used : undefined}>
        {shown && (
          <motion.div className={cn("h-full rounded-full", tone)} initial={{ width: 0 }} animate={{ width: `${Math.max(u.pct, u.used ? 2 : 0)}%` }} transition={{ duration: 0.8, delay: 0.1 * index, ease: [0.16, 1, 0.3, 1] }} />
        )}
      </div>
      {u.note && <p className="mt-1 text-xs text-muted-foreground">{u.note}</p>}
      {u.breakdown && u.breakdown.length > 0 && (
        <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          {u.breakdown.map((b) => (
            <li key={b.label}>
              {b.label}: <span className="tabular-nums text-foreground">{b.used}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const CHECK_KEY = "rp:next-steps-done";
const GROUPS: { tool: keyof NextStepsByTool; label: string; icon: typeof Building2 }[] = [
  { tool: "agencies", label: "Agency Finder", icon: Building2 },
  { tool: "jobs", label: "Job Finder", icon: Briefcase },
  { tool: "property", label: "Property Agent Finder", icon: HomeIcon },
];

function NextSteps({ steps, onSaved }: { steps: NextStepsByTool; onSaved: () => void }) {
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState<keyof NextStepsByTool | null>(null);
  const [draft, setDraft] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      try {
        setDone(JSON.parse(localStorage.getItem(CHECK_KEY) ?? "{}"));
      } catch {
        /* ignore */
      }
    });
    return () => clearTimeout(t);
  }, []);

  // Job Finder keys stay as they were (plain step text) so earlier ticks are kept.
  const key = (tool: keyof NextStepsByTool, s: string) => (tool === "jobs" ? s : `${tool}:${s}`);
  const toggle = (k: string, v: boolean) => {
    const next = { ...done, [k]: v };
    setDone(next);
    localStorage.setItem(CHECK_KEY, JSON.stringify(next));
  };

  async function save(tool: keyof NextStepsByTool) {
    setSaving(true);
    try {
      await apiFetch("/api/dashboard/next-steps", { method: "PUT", body: JSON.stringify({ tool, steps: draft.map((d) => d.trim()).filter(Boolean) }) });
      toast.success("Next steps saved");
      setEditing(null);
      onSaved();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ListChecks className="size-4 text-link" /> Next steps
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        {GROUPS.map(({ tool, label, icon: Icon }) => (
          <section key={tool} aria-label={`${label} next steps`}>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <Icon className="size-3.5" aria-hidden /> {label}
              </h3>
              {editing === tool ? (
                <Button size="sm" variant="accent" onClick={() => save(tool)} disabled={saving}>
                  <Save /> Save
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Edit ${label} next steps`}
                  disabled={editing !== null}
                  onClick={() => {
                    setDraft(steps[tool].length ? steps[tool] : [""]);
                    setEditing(tool);
                  }}
                >
                  <Pencil /> Edit
                </Button>
              )}
            </div>
            {editing === tool ? (
              <div className="space-y-2">
                {draft.map((s, i) => (
                  <Input key={i} value={s} aria-label={`${label} step ${i + 1}`} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? e.target.value : x)))} className="h-9" />
                ))}
                <Button size="sm" variant="outline" onClick={() => setDraft([...draft, ""])} disabled={draft.length >= 12}>
                  <Plus /> Add step
                </Button>
                <p className="text-xs text-muted-foreground">Clear a line to remove it.</p>
              </div>
            ) : steps[tool].length ? (
              <ul className="space-y-2">
                {steps[tool].map((s) => {
                  const k = key(tool, s);
                  const id = `step-${tool}-${s.replace(/\W+/g, "-")}`;
                  return (
                    <li key={s} className="flex items-center gap-3">
                      <Checkbox id={id} checked={Boolean(done[k])} onCheckedChange={(v) => toggle(k, v === true)} />
                      <label htmlFor={id} className={cn("text-sm transition-colors", done[k] && "text-muted-foreground line-through")}>
                        {s}
                      </label>
                      {done[k] && <Check className="ml-auto size-4 text-success" aria-hidden />}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No steps — click Edit to add some.</p>
            )}
          </section>
        ))}
      </CardContent>
    </Card>
  );
}

const TOOL_META = {
  agencies: { label: "Agency Finder", icon: Building2, cls: "bg-brand-accent/12 text-link", open: (id: string) => `/agencies/${id}` },
  jobs: { label: "Job Finder", icon: Briefcase, cls: "bg-highlight/12 text-highlight", open: (id: string) => `/jobs/${id}` },
  property: { label: "Property Agent Finder", icon: HomeIcon, cls: "bg-success/12 text-success", open: () => "/property-agents" },
} as const;

export function ExportList({ items }: { items: ExportEntryInfo[] }) {
  if (!items.length) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
        <FileSpreadsheet className="size-6" aria-hidden />
        No exports yet — download a sheet from any of the three tools and it shows up here.
      </div>
    );
  }
  return (
    <ul className="divide-y">
      {items.map((e) => {
        const m = TOOL_META[e.tool] ?? TOOL_META.agencies;
        return (
          <li key={e.id} className="flex flex-wrap items-center gap-3 py-3">
            <span className={cn("grid size-9 place-items-center rounded-xl", m.cls)}>
              <m.icon className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate font-mono text-sm">{e.fileName}</p>
              <p className="text-xs text-muted-foreground">
                {m.label} · {e.rows} rows{e.dncRemoved ? ` · ${e.dncRemoved} removed by Do Not Contact` : ""} · {formatMyDate(e.at, true)}
              </p>
            </div>
            <div className="flex gap-1">
              <Button asChild size="sm" variant="ghost">
                <Link href={m.open(e.runId)}>{e.tool === "property" ? "Open" : "Open run"}</Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <a href={e.url} download>
                  <Download /> Download
                </a>
              </Button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function ExportListSkeleton() {
  return (
    <div className="space-y-3">
      {Array.from({ length: 3 }).map((_, i) => (
        <div key={i} className="flex items-center gap-3">
          <Skeleton className="size-9 rounded-xl" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-4 w-64" />
            <Skeleton className="h-3 w-40" />
          </div>
          <Skeleton className="h-8 w-24 rounded-lg" />
        </div>
      ))}
    </div>
  );
}
