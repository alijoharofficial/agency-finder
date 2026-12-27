"use client";
import { motion } from "framer-motion";
import { AlertTriangle, Briefcase, Clock, Loader2, Rocket, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { formatMyDate } from "@/components/dashboard/home";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { apiFetch, useApi } from "@/lib/client";
import { DATE_POSTED, DATE_POSTED_LABEL, buildQueries, type DatePosted, type JobProfile, type JobRun, type JobRunSummary } from "@/lib/jobs/types";
import { JSEARCH_EMPLOYMENT_LABEL, JSEARCH_EMPLOYMENT_TYPES, type JSearchEmploymentType } from "@/lib/jobs/jsearch-types";
import { cn } from "@/lib/utils";
import { JSearchDebugCard } from "./jsearch-debug";

export interface JSearchUsageInfo {
  month: string;
  used: number;
  limit: number;
  left: number;
  tracked: boolean;
  configured: boolean;
}

const toLines = (s: string) => s.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);

export function JobsHome() {
  const router = useRouter();
  const profile = useApi<{ profile: JobProfile }>("/api/jobs/profile");
  const usage = useApi<{ usage: JSearchUsageInfo }>("/api/jobs/usage");
  const runs = useApi<{ runs: JobRunSummary[] }>("/api/jobs/runs");
  const [keywords, setKeywords] = useState<string | null>(null);
  const [remote, setRemote] = useState<string | null>(null);
  const [includeRemote, setIncludeRemote] = useState(true);
  const [datePosted, setDatePosted] = useState<DatePosted>("month");
  const [types, setTypes] = useState<JSearchEmploymentType[]>([]);
  const [starting, setStarting] = useState(false);

  // Fill the form from the saved profile once it loads (the user can still edit it per run).
  const p = profile.data?.profile;
  useEffect(() => {
    if (!p) return;
    const t = setTimeout(() => {
      setKeywords((k) => k ?? p.keywords.join("\n"));
      setRemote((r) => r ?? p.remoteQueries.join("\n"));
    });
    return () => clearTimeout(t);
  }, [p]);

  const kw = useMemo(() => toLines(keywords ?? ""), [keywords]);
  const rq = useMemo(() => (includeRemote ? toLines(remote ?? "") : []), [remote, includeRemote]);
  const needed = buildQueries(kw, rq).length;
  const u = usage.data?.usage;
  const demo = u ? !u.configured : false;
  const blocked = Boolean(u && u.configured && needed > u.left);

  async function start() {
    setStarting(true);
    try {
      const { run } = await apiFetch<{ run: JobRun }>("/api/jobs/runs", { method: "POST", body: JSON.stringify({ keywords: kw, remoteQueries: rq, datePosted, employmentTypes: types }) });
      toast.success(`Search started — ${run.queries.length} requests`);
      router.push(`/jobs/${run.id}`);
    } catch (e) {
      toast.error((e as Error).message);
      setStarting(false);
    }
  }

  return (
    <>
      <PageHeader
        title={
          <>
            Job Finder <span className="text-gradient">· pitch yourself</span>
          </>
        }
        description="Find companies in the Klang Valley (and remote roles in Malaysia) hiring for your skills, enrich them with contacts and export an outreach sheet."
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card id="new" className="scroll-mt-24 lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Search className="size-4 text-link" /> New search
            </CardTitle>
            <CardDescription>
              One JSearch request per line, in order: each keyword is searched as “keyword in Kuala Lumpur”. Defaults come from your profile in Settings.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {keywords === null ? (
              <Skeleton className="h-64 rounded-xl" />
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="kw">Keywords ({kw.length})</Label>
                  <textarea
                    id="kw"
                    value={keywords}
                    onChange={(e) => setKeywords(e.target.value)}
                    rows={12}
                    className="w-full rounded-xl border bg-background px-3 py-2 font-mono text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>
                <div className="space-y-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="rq">Remote searches ({rq.length})</Label>
                      <div className="flex items-center gap-2">
                        <Switch id="incl-remote" checked={includeRemote} onCheckedChange={setIncludeRemote} />
                        <Label htmlFor="incl-remote" className="text-xs font-normal text-muted-foreground">
                          Include
                        </Label>
                      </div>
                    </div>
                    <textarea
                      id="rq"
                      value={remote ?? ""}
                      onChange={(e) => setRemote(e.target.value)}
                      rows={3}
                      disabled={!includeRemote}
                      className="w-full rounded-xl border bg-background px-3 py-2 font-mono text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                    />
                    <p className="text-xs text-muted-foreground">Sent as-is with work_from_home=true.</p>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="date">Date posted</Label>
                    <Select id="date" value={datePosted} onChange={(e) => setDatePosted(e.target.value as DatePosted)}>
                      {DATE_POSTED.map((d) => (
                        <option key={d} value={d}>
                          {DATE_POSTED_LABEL[d]}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <fieldset className="space-y-2">
                    <legend className="text-sm font-medium">Employment type</legend>
                    <div className="flex flex-wrap gap-1.5">
                      {JSEARCH_EMPLOYMENT_TYPES.map((t) => {
                        const on = types.includes(t);
                        return (
                          <button
                            key={t}
                            type="button"
                            aria-pressed={on}
                            onClick={() => setTypes(on ? types.filter((x) => x !== t) : [...types, t])}
                            className={cn("rounded-full border px-3 py-1 text-xs transition-colors", on ? "border-brand-accent bg-brand-accent/15 text-foreground" : "text-muted-foreground hover:text-foreground")}
                          >
                            {JSEARCH_EMPLOYMENT_LABEL[t]}
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-xs text-muted-foreground">{types.length ? `Sent as employment_types=${types.join(",")}` : "Any — not sent to JSearch."}</p>
                  </fieldset>
                </div>
              </div>
            )}

            <div
              className={cn(
                "flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between",
                blocked ? "border-danger/40 bg-danger/8" : "bg-muted/30",
              )}
              aria-live="polite"
            >
              <div className="text-sm">
                {u ? (
                  demo ? (
                    <p>
                      <Badge variant="outline">Demo data</Badge> JSEARCH_API_KEY isn&apos;t set, so this run uses fictional jobs and no requests.
                    </p>
                  ) : (
                    <>
                      <p>
                        This search will use <strong className="tabular-nums">{needed}</strong> JSearch request{needed === 1 ? "" : "s"}.
                      </p>
                      <p className="text-muted-foreground">
                        <span className="tabular-nums">
                          {u.used} of {u.limit}
                        </span>{" "}
                        used this month · {u.left} left · resets on the 1st
                      </p>
                      {blocked && (
                        <p className="mt-1 flex items-center gap-1.5 text-danger">
                          <AlertTriangle className="size-4" /> That would go past {u.limit}. Remove {needed - u.left} line{needed - u.left === 1 ? "" : "s"} or wait for the reset.
                        </p>
                      )}
                    </>
                  )
                ) : (
                  <Skeleton className="h-10 w-72" />
                )}
              </div>
              <Button variant="accent" size="lg" onClick={start} disabled={starting || !needed || blocked || !u}>
                {starting ? <Loader2 className="animate-spin" /> : <Rocket />} Start search
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Your profile</CardTitle>
            <CardDescription>Used to filter and score jobs. Edit it in Settings.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {p ? (
              <>
                <ProfileLine label="Target titles" value={p.targetTitles.join(", ")} />
                <ProfileLine label="Minimum pay" value={`RM ${p.minMonthlyPay.toLocaleString("en-MY")} / month`} />
                <ProfileLine label="Area" value={`${p.areas.length} places around KL · remote in Malaysia`} />
                <ProfileLine label="Work setup" value={p.workSetups.join(", ")} />
                <ProfileLine label="Job types" value={p.jobTypes.join(", ")} />
                <ProfileLine label="Availability" value={p.availability} />
                <Button asChild variant="outline" size="sm" className="mt-2">
                  <Link href="/settings#profile">Edit profile</Link>
                </Button>
              </>
            ) : (
              Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-9" />)
            )}
          </CardContent>
        </Card>
      </div>

      <JSearchDebugCard
        configured={Boolean(u?.configured)}
        onDone={() => {
          void usage.reload();
          void runs.reload();
        }}
      />

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Recent Job Finder runs</CardTitle>
          <CardDescription>Runs are saved in Upstash for 30 days.</CardDescription>
        </CardHeader>
        <CardContent>
          {!runs.data ? (
            <div className="space-y-2">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-16 rounded-xl" />
              ))}
            </div>
          ) : runs.data.runs.length ? (
            <ul className="space-y-2">
              {runs.data.runs.map((r, i) => (
                <JobRunRow key={r.id} run={r} index={i} />
              ))}
            </ul>
          ) : (
            <EmptyState icon={Briefcase} title="No Job Finder runs yet" description="Start a search above — with the default 14 keywords + 2 remote searches it uses 16 requests." />
          )}
        </CardContent>
      </Card>
    </>
  );
}

function ProfileLine({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p>{value}</p>
    </div>
  );
}

export function JobRunRow({ run, index }: { run: JobRunSummary; index: number }) {
  return (
    <motion.li initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.04 }} className="relative flex flex-wrap items-center gap-3 rounded-xl border p-3 transition-colors hover:bg-muted/40">
      <span className="grid size-9 place-items-center rounded-xl bg-highlight/12 text-highlight">
        <Briefcase className="size-4" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <Link href={`/jobs/${run.id}`} className="font-medium after:absolute after:inset-0 after:content-['']">
          {run.companies} companies · {run.kept} jobs
        </Link>
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          <Clock className="size-3" aria-hidden /> {formatMyDate(run.createdAt, true)} · {run.cursor}/{run.queries} searches · {run.filtered} filtered out
        </p>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {run.demo && <Badge variant="outline">Demo</Badge>}
        <Badge variant="success">A {run.tiers["Job A"] ?? 0}</Badge>
        <Badge variant="accent">B {run.tiers["Job B"] ?? 0}</Badge>
        <Badge variant={run.status === "done" ? "outline" : run.status === "running" ? "accent" : "warning"} className="capitalize">
          {run.status}
        </Badge>
      </div>
    </motion.li>
  );
}
