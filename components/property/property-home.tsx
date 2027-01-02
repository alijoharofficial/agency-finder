"use client";
import { AlertTriangle, CheckCircle2, Home, Loader2, Pause, Search, XCircle } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { formatMyDate } from "@/components/dashboard/home";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch, useApi } from "@/lib/client";
import { AZ_LICENCE_LOOKUP, RESULT_LIMITS, type PropertyRun, type PropertyRunSummary, type PropertySettings } from "@/lib/property/types";
import { cn } from "@/lib/utils";
import { AgentsTable } from "./agents-table";

interface Estimate {
  demo: boolean;
  budget: { max: number; perRun: number; dailyLimit: number; dailyUsed: number; monthlyStartable: number; limitedBy: string };
  monthUsed: number;
  monthLimit: number;
  blocked: boolean;
  message?: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function PropertyHome() {
  const settings = useApi<{ settings: PropertySettings }>("/api/property-agents/settings");
  const runs = useApi<{ runs: PropertyRunSummary[] }>("/api/property-agents/runs");
  const s = settings.data?.settings;
  const [cities, setCities] = useState<string[] | null>(null);
  const [terms, setTerms] = useState<string[] | null>(null);
  const [limit, setLimit] = useState<number>(25);
  const [maxReq, setMaxReq] = useState<string | null>(null);
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [run, setRun] = useState<PropertyRun | null>(null);
  const [agentsVersion, setAgentsVersion] = useState(0);
  const stopRef = useRef(false);
  const [looping, setLooping] = useState(false);

  useEffect(() => {
    if (!s) return;
    const t = setTimeout(() => {
      setCities((c) => c ?? s.cities);
      setTerms((x) => x ?? s.terms);
      setMaxReq((m) => m ?? String(s.maxRequestsPerRun));
    });
    return () => clearTimeout(t);
  }, [s]);

  const chosenCities = useMemo(() => cities ?? [], [cities]);
  const chosenTerms = useMemo(() => terms ?? [], [terms]);

  async function check() {
    setChecking(true);
    try {
      const q = new URLSearchParams(Number(maxReq) > 0 ? { maxRequests: String(Number(maxReq)) } : {});
      const { estimate } = await apiFetch<{ estimate: Estimate }>(`/api/property-agents/estimate?${q}`);
      setEstimate(estimate);
      setConfirmOpen(true);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setChecking(false);
    }
  }

  const loop = useCallback(async (start: PropertyRun) => {
    stopRef.current = false;
    setLooping(true);
    let r = start;
    let failures = 0;
    setRun(r);
    try {
    while (r.status === "running" && !stopRef.current) {
      try {
        const res = await apiFetch<{ run: PropertyRun }>(`/api/property-agents/runs/${r.id}/step`, { method: "POST", noRedirect: true });
        r = res.run;
        failures = 0;
        setRun(r);
        setAgentsVersion((v) => v + 1);
      } catch (e) {
        const status = (e as { status?: number }).status;
        failures++;
        if (status === 409 && failures < 10) {
          await sleep(2000);
          continue;
        }
        if (failures >= 4) {
          toast.error(`Paused: ${(e as Error).message} — press Resume under Recent searches.`, { id: "pa-step" });
          return;
        }
        await sleep(1500 * failures);
      }
    }
    } finally {
      setLooping(false);
    }
    setAgentsVersion((v) => v + 1);
    runs.reload();
    if (r.status === "done") toast.success(`Done — ${r.newIds.length} new agent${r.newIds.length === 1 ? "" : "s"} with email`, { id: "pa-step" });
    else if (r.status === "error") toast.error(r.stopReason ?? "Search failed", { id: "pa-step" });
  }, [runs]);

  async function start() {
    setConfirmOpen(false);
    try {
      const { run } = await apiFetch<{ run: PropertyRun }>("/api/property-agents/runs", { method: "POST", body: JSON.stringify({ cities: chosenCities, terms: chosenTerms, limit, maxRequests: estimate?.budget.max || undefined, confirmed: true }) });
      await loop(run);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function resume(id: string) {
    try {
      const { run } = await apiFetch<{ run: PropertyRun }>(`/api/property-agents/runs/${id}`);
      await loop(run);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function stop() {
    stopRef.current = true;
    if (!run) return;
    try {
      const { run: r } = await apiFetch<{ run: PropertyRun }>(`/api/property-agents/runs/${run.id}/stop`, { method: "POST" });
      setRun(r);
      setAgentsVersion((v) => v + 1);
      runs.reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  const busy = looping && run?.status === "running";
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  return (
    <>
      <PageHeader
        title={
          <>
            Property Agent Finder <span className="text-gradient">· Arizona</span>
          </>
        }
        description="Find real estate agents around Phoenix with Google Places (New) and keep only those whose own website publishes a usable email. Agents you have seen are never shown again."
        actions={
          <Button asChild variant="outline" size="sm">
            <a href={AZ_LICENCE_LOOKUP} target="_blank" rel="noreferrer">
              AZRE licence lookup
            </a>
          </Button>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card id="new" className="scroll-mt-24 lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Search className="size-4 text-link" /> New search
            </CardTitle>
            <CardDescription>
              Searches each city and term, then the next pages and smaller areas, skipping every agent already seen. It stops at your number of new agents with email or at the request limit. Edit the lists in Settings.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {!s || cities === null || terms === null ? (
              <Skeleton className="h-48 rounded-xl" />
            ) : (
              <>
                <ChipGroup legend={`Cities in ${s.state} (${chosenCities.length})`} options={s.cities} chosen={chosenCities} onToggle={(v) => setCities(toggle(chosenCities, v))} />
                <ChipGroup legend={`Search terms (${chosenTerms.length})`} options={s.terms} chosen={chosenTerms} onToggle={(v) => setTerms(toggle(chosenTerms, v))} />
                <div className="flex flex-wrap items-end gap-4">
                  <div className="w-60 space-y-2">
                    <Label htmlFor="limit">New agents with email</Label>
                    <Select id="limit" value={String(limit)} onChange={(e) => setLimit(Number(e.target.value))}>
                      {RESULT_LIMITS.map((n) => (
                        <option key={n} value={n}>
                          {n} agents{n === 25 ? " (default)" : ""}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="w-44 space-y-2">
                    <Label htmlFor="maxreq">Max Google requests</Label>
                    <Input id="maxreq" inputMode="numeric" value={maxReq ?? ""} onChange={(e) => setMaxReq(e.target.value.replace(/\D/g, "").slice(0, 3))} />
                  </div>
                  <Button variant="accent" className="ml-auto" onClick={check} disabled={checking || busy || !chosenCities.length || !chosenTerms.length}>
                    {checking ? <Loader2 className="animate-spin" /> : <Search />} Check cost and search
                  </Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent searches</CardTitle>
            <CardDescription>Agents with email, your statuses and notes are kept. Searches are kept 30 days.</CardDescription>
          </CardHeader>
          <CardContent>
            {runs.error ? (
              <p className="text-sm text-danger">Could not load: {runs.error}</p>
            ) : !runs.data ? (
              <Skeleton className="h-32 rounded-xl" />
            ) : runs.data.runs.length === 0 ? (
              <p className="text-sm text-muted-foreground">No searches yet.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {runs.data.runs.slice(0, 6).map((r) => (
                  <li key={r.id} className="flex items-center gap-2">
                    <RunBadge status={r.status} />
                    <span className="min-w-0 flex-1 truncate">
                      {r.cities.join(", ")} · {r.withEmail} with email · {r.requestsUsed} req
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">{formatMyDate(r.createdAt)}</span>
                    {r.status === "running" && r.version === 2 && run?.id !== r.id && (
                      <Button size="sm" variant="ghost" onClick={() => resume(r.id)}>
                        Resume
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      {run && <RunPanel run={run} onStop={stop} busy={busy} />}

      <AgentsTable version={agentsVersion} runId={run?.id ?? runs.data?.runs.find((r) => r.version === 2)?.id} running={busy} />

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent title="Confirm Google requests" description="Nothing has been sent to Google yet.">
          {estimate && <EstimateBody e={estimate} limit={limit} />}
          <div className="mt-6 flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="outline">Cancel</Button>
            </DialogClose>
            <Button variant="accent" onClick={start} disabled={!estimate || estimate.blocked}>
              {estimate?.demo ? "Run demo search" : `Use up to ${estimate?.budget.max ?? 0} request${estimate?.budget.max === 1 ? "" : "s"}`}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function EstimateBody({ e, limit }: { e: Estimate; limit: number }) {
  const b = e.budget;
  return (
    <div className="space-y-3 text-sm">
      {e.demo ? (
        <p className="rounded-xl border border-warning/30 bg-warning/8 p-3">{e.message}</p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-2">
            <Stat label="Google requests (at most)" value={b.max} />
            <Stat label="Set by" value={<span className="text-base">{b.limitedBy}</span>} />
            <Stat label="Today (this tool)" value={`${b.dailyUsed} of ${b.dailyLimit}`} tone={b.dailyUsed + b.max >= b.dailyLimit * 0.8 ? "warn" : undefined} />
            <Stat label="This month (all tools)" value={`${e.monthUsed} of ${e.monthLimit}`} tone={e.monthUsed + b.max >= e.monthLimit * 0.8 ? "warn" : undefined} />
          </dl>
          <p className="text-muted-foreground">
            It stops as soon as {limit} new agents with a checked email are found, so it often uses fewer requests. Agents already seen are skipped before their website is opened. Failed requests are not counted. Website checks are free.
          </p>
          {e.message && (
            <p className={cn("flex gap-2 rounded-xl border p-3", e.blocked ? "border-danger/30 bg-danger/8 text-danger" : "border-warning/30 bg-warning/8")}>
              <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {e.message}
            </p>
          )}
        </>
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: React.ReactNode; tone?: "warn" }) {
  return (
    <div className="rounded-xl border bg-muted/30 p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("mt-0.5 text-lg font-semibold tabular-nums", tone === "warn" && "text-warning")}>{value}</dd>
    </div>
  );
}

function ChipGroup({ legend, options, chosen, onToggle }: { legend: string; options: string[]; chosen: string[]; onToggle: (v: string) => void }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => {
          const on = chosen.includes(o);
          return (
            <button
              key={o}
              type="button"
              aria-pressed={on}
              onClick={() => onToggle(o)}
              className={cn("rounded-full border px-3 py-1.5 text-sm transition-colors", on ? "border-brand-accent/50 bg-brand-accent/12 text-foreground" : "text-muted-foreground hover:bg-muted")}
            >
              {on && <CheckCircle2 className="mr-1 inline size-3.5 text-link" aria-hidden />}
              {o}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

function RunBadge({ status }: { status: PropertyRun["status"] }) {
  if (status === "done") return <Badge variant="success">Done</Badge>;
  if (status === "running") return <Badge variant="accent">Running</Badge>;
  if (status === "stopped") return <Badge variant="warning">Stopped</Badge>;
  return <Badge variant="danger">Failed</Badge>;
}

function RunPanel({ run, onStop, busy }: { run: PropertyRun; onStop: () => void; busy: boolean }) {
  if (run.version !== 2) return null;
  const c = run.counters;
  const failedOnly = run.status === "error" && run.newIds.length === 0;
  const stats: [string, number, string?][] = [
    ["checked", c.checked],
    ["new with email", c.newWithEmail, "text-success"],
    ["no email", c.noEmail + c.noWebsite],
    ["already seen", c.alreadySeen],
    [c.websiteErrors === 1 ? "website error" : "website errors", c.websiteErrors, c.websiteErrors ? "text-warning" : undefined],
    ...(c.duplicates ? ([[c.duplicates === 1 ? "duplicate" : "duplicates", c.duplicates]] as [string, number][]) : []),
    ...(c.doNotContact ? ([["Do Not Contact", c.doNotContact]] as [string, number][]) : []),
    [run.requestsUsed === 1 ? "Google request" : "Google requests", run.requestsUsed],
  ];
  return (
    <Card className="mt-4" aria-live="polite">
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-2">
            {busy ? <Loader2 className="size-4 animate-spin text-link" /> : failedOnly ? <XCircle className="size-4 text-danger" /> : <Home className="size-4 text-link" />}
            {busy ? "Searching and checking websites…" : failedOnly ? "Search failed" : "Search finished"}
            <RunBadge status={run.status} />
            {run.demo && <Badge variant="outline">Demo data</Badge>}
          </CardTitle>
          <CardDescription className="mt-1">
            {run.params.cities.join(", ")} · goal {run.params.limit} new agents with email · up to {run.demo ? 0 : run.params.maxRequests} Google requests
          </CardDescription>
        </div>
        {busy && (
          <Button size="sm" variant="outline" onClick={onStop}>
            <Pause /> Stop
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="flex flex-wrap gap-x-3 gap-y-1 rounded-xl border bg-muted/30 p-3 text-sm tabular-nums" data-testid="pa-counters">
          {stats.map(([label, n, tone], i) => (
            <span key={label} className="whitespace-nowrap">
              {i > 0 && <span className="mr-3 text-muted-foreground/60">|</span>}
              <strong className={cn("font-semibold", tone)}>{n}</strong> {label}
            </span>
          ))}
        </p>
        {run.errors.length > 0 && (
          <div className="space-y-2">
            {dedupeErrors(run.errors).map((e) => (
              <div key={e.kind + e.message} className="rounded-xl border border-danger/30 bg-danger/8 p-3 text-sm">
                <p className="font-medium text-danger">
                  {e.message}
                  {e.count > 1 ? ` (${e.count} searches)` : ""}
                </p>
                {e.fix && <p className="mt-0.5 text-foreground/80">Next step: {e.fix}</p>}
              </div>
            ))}
          </div>
        )}
        {!busy && run.stage === "done" && (
          <div className="rounded-xl border p-3 text-sm">
            <p className="font-medium">{run.stopReason}</p>
            {run.suggestion && <p className="mt-0.5 text-muted-foreground">{run.suggestion}</p>}
          </div>
        )}
        <details>
          <summary className="cursor-pointer text-sm text-muted-foreground">Activity log ({run.log.length})</summary>
          <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto font-mono text-xs">
            {run.log.map((l, i) => (
              <li key={i} className={cn(l.level === "error" && "text-danger", l.level === "warn" && "text-warning")}>
                {new Date(l.at).toLocaleTimeString()} · {l.message}
              </li>
            ))}
          </ul>
        </details>
        {!busy && (
          <p className="text-xs text-muted-foreground">
            New agents are under “New this run” below. <Link href="/settings#property" className="text-link underline-offset-4 hover:underline">Request limits and seen list</Link>
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function dedupeErrors(errors: PropertyRun["errors"]) {
  const map = new Map<string, { kind: string; message: string; fix?: string; count: number }>();
  for (const e of errors) {
    const k = e.kind + e.message;
    const cur = map.get(k);
    if (cur) cur.count++;
    else map.set(k, { kind: e.kind, message: e.message, fix: e.fix, count: 1 });
  }
  return [...map.values()];
}
