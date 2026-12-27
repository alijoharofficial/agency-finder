"use client";
import { Briefcase, Loader2, RotateCcw, Save, UserRound, Zap } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { JSearchUsageInfo } from "@/components/jobs/jobs-home";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import type { TestKeyResponse } from "@/lib/api-types";
import { apiFetch, useApi } from "@/lib/client";
import { JOB_TYPES, WORK_SETUPS, WORK_SETUP_LABEL, type JobProfile, type JobType, type WorkSetup } from "@/lib/jobs/types";
import { cn } from "@/lib/utils";

const toLines = (s: string) => s.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);

function LinesField({ id, label, value, onChange, rows = 6, hint }: { id: string; label: string; value: string[]; onChange: (v: string[]) => void; rows?: number; hint?: string }) {
  const [text, setText] = useState(value.join("\n"));
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>
        {label} <span className="font-normal text-muted-foreground">({toLines(text).length})</span>
      </Label>
      <textarea
        id={id}
        value={text}
        rows={rows}
        onChange={(e) => {
          setText(e.target.value);
          onChange(toLines(e.target.value));
        }}
        className="w-full rounded-xl border bg-background px-3 py-2 text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** "My profile" for Job Finder: saved in Upstash, used to filter and score jobs. */
export function ProfileSection() {
  const { data, reload } = useApi<{ profile: JobProfile; defaults: JobProfile }>("/api/jobs/profile");
  const [p, setP] = useState<JobProfile | null>(null);
  const [version, setVersion] = useState(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!data) return;
    const t = setTimeout(() => setP(data.profile));
    return () => clearTimeout(t);
  }, [data]);

  if (!p || !data) return <Skeleton className="h-[40rem] rounded-2xl" />;

  const set = <K extends keyof JobProfile>(k: K, v: JobProfile[K]) => setP({ ...p, [k]: v });
  const toggle = <T extends string>(list: T[], v: T, on: boolean) => (on ? [...new Set([...list, v])] : list.filter((x) => x !== v));

  async function save() {
    setSaving(true);
    try {
      await apiFetch("/api/jobs/profile", { method: "PUT", body: JSON.stringify(p) });
      toast.success("Profile saved");
      void reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card id="profile" className="scroll-mt-24">
      <CardHeader className="flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <UserRound className="size-4 text-link" /> My profile (Job Finder)
          </CardTitle>
          <CardDescription className="mt-1">Saved in Upstash. Filters and scores every job; keywords prefill new searches.</CardDescription>
        </div>
        <div className="flex gap-2">
          <Button
            variant="ghost"
            onClick={() => {
              setP(data.defaults);
              setVersion((v) => v + 1);
              toast.message("Defaults loaded — press Save to keep them");
            }}
          >
            <RotateCcw /> Defaults
          </Button>
          <Button variant="accent" onClick={save} disabled={saving}>
            {saving ? <Loader2 className="animate-spin" /> : <Save />} Save profile
          </Button>
        </div>
      </CardHeader>
      <CardContent key={version} className="grid gap-5 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="pf-name">Name (dashboard greeting)</Label>
          <Input id="pf-name" value={p.name} onChange={(e) => set("name", e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label htmlFor="pf-pay">Minimum pay (RM / month)</Label>
            <Input id="pf-pay" type="number" min={0} step={100} value={p.minMonthlyPay} onChange={(e) => set("minMonthlyPay", Math.max(0, Number(e.target.value) || 0))} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="pf-avail">Availability</Label>
            <Input id="pf-avail" value={p.availability} onChange={(e) => set("availability", e.target.value)} />
          </div>
        </div>
        <LinesField id="pf-titles" label="Target titles" value={p.targetTitles} onChange={(v) => set("targetTitles", v)} rows={8} hint="Used for the title-match part of the score." />
        <LinesField id="pf-areas" label="Area (about 60 minutes from KL)" value={p.areas} onChange={(v) => set("areas", v)} rows={8} hint="Jobs outside these places are filtered out unless they are remote in Malaysia." />
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Work setup</legend>
          <div className="flex flex-wrap gap-4">
            {WORK_SETUPS.map((w) => (
              <label key={w} className="flex items-center gap-2 text-sm">
                <Checkbox checked={p.workSetups.includes(w)} onCheckedChange={(v) => set("workSetups", toggle<WorkSetup>(p.workSetups, w, v === true))} />
                {WORK_SETUP_LABEL[w]}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Job types</legend>
          <div className="flex flex-wrap gap-4">
            {JOB_TYPES.map((t) => (
              <label key={t} className="flex items-center gap-2 text-sm capitalize">
                <Checkbox checked={p.jobTypes.includes(t)} onCheckedChange={(v) => set("jobTypes", toggle<JobType>(p.jobTypes, t, v === true))} />
                {t}
              </label>
            ))}
          </div>
        </fieldset>
        <LinesField id="pf-kw" label="Default keywords (one per line)" value={p.keywords} onChange={(v) => set("keywords", v)} rows={10} hint='Searched as "keyword in Kuala Lumpur", one request each.' />
        <div className="space-y-5">
          <LinesField id="pf-remote" label="Remote searches" value={p.remoteQueries} onChange={(v) => set("remoteQueries", v)} rows={3} hint="Sent as-is with work_from_home=true." />
          <LinesField id="pf-big" label="Big brands (labelled, skipped when enriching)" value={p.bigBrands} onChange={(v) => set("bigBrands", v)} rows={5} />
        </div>
      </CardContent>
    </Card>
  );
}

export function JSearchCard() {
  const { data, reload } = useApi<{ usage: JSearchUsageInfo }>("/api/jobs/usage");
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<TestKeyResponse | null>(null);
  const u = data?.usage;
  const pct = u ? Math.min(100, (100 * u.used) / u.limit) : 0;

  async function test() {
    setTesting(true);
    try {
      const r = await apiFetch<TestKeyResponse>("/api/jobs/test", { method: "POST" });
      setResult(r);
      if (r.ok) toast.success(r.message);
      else toast.error(r.message);
      void reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTesting(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2">
            <Briefcase className="size-4 text-link" /> JSearch (RapidAPI)
          </CardTitle>
          {u ? <Badge variant={u.configured ? "success" : "warning"}>{u.configured ? "Connected" : "Not connected — demo data"}</Badge> : <Skeleton className="h-5 w-24" />}
        </div>
        <CardDescription>Job search for Job Finder. The free Basic plan allows 200 requests a month; every request is counted here.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {u ? (
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>
                Used in {u.month}: <strong className="tabular-nums text-foreground">{u.used}</strong> of {u.limit}
              </span>
              <span className="tabular-nums">{u.left} left</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div className={cn("h-full rounded-full", pct >= 90 ? "bg-danger" : "bg-gradient-to-r from-brand-accent to-brand-accent-2")} style={{ width: `${pct}%` }} />
            </div>
            <p className="font-mono text-[11px] text-muted-foreground">JSEARCH_API_KEY · JSEARCH_MONTHLY_LIMIT={u.limit}</p>
          </div>
        ) : (
          <Skeleton className="h-12" />
        )}
        <Button onClick={test} disabled={testing || !u?.configured} variant="outline" size="sm">
          {testing ? <Loader2 className="animate-spin" /> : <Zap />} Test
        </Button>
        <p className="text-xs text-muted-foreground">Uses 1 request.</p>
        {result && <p className={cn("rounded-xl p-2 text-xs", result.ok ? "bg-success/10 text-success" : "bg-danger/10 text-danger")}>{result.message}</p>}
      </CardContent>
    </Card>
  );
}
