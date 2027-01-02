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
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch, useApi } from "@/lib/client";
import { AZ_LICENCE_LOOKUP, RESULT_LIMITS, type PropertyRun, type PropertyRunSummary, type PropertySettings } from "@/lib/property/types";
import { cn } from "@/lib/utils";
import { AgentsTable } from "./agents-table";

interface Estimate {
  demo: boolean;
  queries: number;
  requests: number;
  pageSize: number;
  used: number;
  limit: number;
  startable: number;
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
    });
    return () => clearTimeout(t);
  }, [s]);

  const chosenCities = useMemo(() => cities ?? [], [cities]);
  const chosenTerms = useMemo(() => terms ?? [], [terms]);

  async function check() {
    setChecking(true);
    try {
      const q = new URLSearchParams({ cities: chosenCities.join("|"), terms: chosenTerms.join("|"), limit: String(limit) });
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
    if (r.status === "done") toast.success(`Done — ${r.agents.length} agents saved`, { id: "pa-step" });
    else if (r.status === "error") toast.error(r.stopReason ?? "Search failed", { id: "pa-step" });
  }, [runs]);

  async function start() {
    setConfirmOpen(false);
    try {
      const { run } = await apiFetch<{ run: PropertyRun }>("/api/property-agents/runs", { method: "POST", body: JSON.stringify({ cities: chosenCities, terms: chosenTerms, limit, confirmed: true }) });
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
        description="Find real estate agents and small teams around Phoenix with Google Places (New), check their own websites for a published email, and track outreach."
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
              One Google request per city and term (“real estate agent in Mesa, AZ”). It stops as soon as it has your limit of new agents. Edit the lists in Settings.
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
                  <div className="w-52 space-y-2">
                    <Label htmlFor="limit">Result limit</Label>
                    <Select id="limit" value={String(limit)} onChange={(e) => setLimit(Number(e.target.value))}>
                      {RESULT_LIMITS.map((n) => (
                        <option key={n} value={n}>
                          {n} agents{n === 25 ? " (default)" : ""}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    Up to <strong className="text-foreground tabular-nums">{chosenCities.length * chosenTerms.length}</strong> Google request{chosenCities.length * chosenTerms.length === 1 ? "" : "s"}
                  </p>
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
            <CardDescription>Google data is kept 30 days; your statuses and notes are kept.</CardDescription>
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
                      {r.cities.join(", ")} · {r.agents} agents · {r.requestsUsed} req
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">{formatMyDate(r.createdAt)}</span>
                    {r.status === "running" && run?.id !== r.id && (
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

      <AgentsTable version={agentsVersion} />

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent title="Confirm Google requests" description="Nothing has been sent to Google yet.">
          {estimate && <EstimateBody e={estimate} limit={limit} />}
          <div className="mt-6 flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="outline">Cancel</Button>
            </DialogClose>
            <Button variant="accent" onClick={start} disabled={!estimate || estimate.blocked}>
              {estimate?.demo ? "Run demo search" : `Use up to ${estimate?.requests ?? 0} requests`}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function EstimateBody({ e, limit }: { e: Estimate; limit: number }) {
  const after = e.used + e.requests;
  return (
    <div className="space-y-3 text-sm">
      {e.demo ? (
        <p className="rounded-xl border border-warning/30 bg-warning/8 p-3">{e.message}</p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-2">
            <Stat label="Google requests (at most)" value={e.requests} />
            <Stat label="Results asked per request" value={e.pageSize} />
            <Stat label="Used this month" value={`${e.used} of ${e.limit}`} />
            <Stat label="After this search (at most)" value={`${after} of ${e.limit}`} tone={after >= e.limit * 0.8 ? "warn" : undefined} />
          </dl>
          <p className="text-muted-foreground">
            It stops early once {limit} new agents are found, so it often uses fewer. Failed requests are not counted. Websites are then checked for a published email (free, no Google request).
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
  const failedOnly = run.status === "error" && run.agents.length === 0;
  const scanned = Math.min(run.scanCursor, run.agents.length);
  return (
    <Card className="mt-4" aria-live="polite">
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-2">
            {busy ? <Loader2 className="size-4 animate-spin text-link" /> : failedOnly ? <XCircle className="size-4 text-danger" /> : <Home className="size-4 text-link" />}
            {busy ? (run.stage === "search" ? "Searching Google…" : "Checking websites…") : failedOnly ? "Search failed" : "Search finished"}
            <RunBadge status={run.status} />
            {run.demo && <Badge variant="outline">Demo data</Badge>}
          </CardTitle>
          <CardDescription className="mt-1">
            {run.stage === "search"
              ? `${run.cursor} of ${run.queries.length} searches · ${run.agents.length} of ${run.params.limit} agents`
              : `${run.agents.length} agents · websites checked ${scanned} of ${run.agents.length}`}{" "}
            · {run.requestsUsed} Google request{run.requestsUsed === 1 ? "" : "s"} used · {run.duplicates} duplicates skipped
          </CardDescription>
        </div>
        {busy && (
          <Button size="sm" variant="outline" onClick={onStop}>
            <Pause /> Stop
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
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
        {!busy && run.status !== "error" && run.agents.length === 0 && (
          <p className="rounded-xl border bg-muted/30 p-3 text-sm">
            Google answered every search but returned {run.duplicates ? "only agents you already have" : "no agents"}. Try other cities or terms.
          </p>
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
            The agents are in the table below. <Link href="/settings#limits" className="text-link underline-offset-4 hover:underline">Monthly limits</Link>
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
