"use client";
import { CheckCircle2, Eye, Gauge, Home, Loader2, PlugZap, RefreshCw, RotateCcw, Save, ShieldCheck, Trash2, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import type { DashboardResponse } from "@/lib/api-types";
import { apiFetch, useApi } from "@/lib/client";
import { TEST_INFO, TEST_SERVICES, type TestResult, type TestService } from "@/lib/connection-tests";
import type { PropertySettings, SeenStats } from "@/lib/property/types";
import type { RecheckReport } from "@/lib/shared/recheck";
import { cn } from "@/lib/utils";

// ─── Test connection ─────────────────────────────────────────────────────────────────────

export function ConnectionTests() {
  const [results, setResults] = useState<Partial<Record<TestService, TestResult>>>({});
  const [running, setRunning] = useState<TestService | null>(null);
  const [confirm, setConfirm] = useState<TestService | null>(null);

  async function run(s: TestService) {
    setConfirm(null);
    setRunning(s);
    try {
      const r = await apiFetch<TestResult>(`/api/settings/test/${s}`, { method: "POST", body: JSON.stringify({ confirmed: true }) });
      setResults((x) => ({ ...x, [s]: r }));
      if (r.ok) toast.success(r.title);
      else toast.error(r.title);
    } catch (e) {
      setResults((x) => ({ ...x, [s]: { ok: false, service: s, title: "Test could not run", detail: (e as Error).message, used: "Unknown" } }));
    } finally {
      setRunning(null);
    }
  }

  return (
    <Card id="tests" className="scroll-mt-24">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <PlugZap className="size-4 text-link" /> Test connection
        </CardTitle>
        <CardDescription>Each test shows what it costs first. Free ones run straight away; the others ask you to confirm.</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {TEST_SERVICES.map((s) => {
            const info = TEST_INFO[s];
            const r = results[s];
            return (
              <li key={s} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {info.name} {info.free ? <Badge variant="success">Free</Badge> : <Badge variant="warning">Uses quota</Badge>}
                  </p>
                  <p className="text-xs text-muted-foreground">Cost: {info.cost}</p>
                  {r && (
                    <div role="status" className={cn("mt-2 rounded-xl p-3 text-sm", r.ok ? "bg-success/10" : "bg-danger/10")}>
                      <p className={cn("flex items-center gap-1.5 font-medium", r.ok ? "text-success" : "text-danger")}>
                        {r.ok ? <CheckCircle2 className="size-4" /> : <XCircle className="size-4" />} {r.title}
                      </p>
                      {r.detail && <p className="mt-0.5 text-foreground/80">{r.ok ? r.detail : `Next step: ${r.detail}`}</p>}
                      <p className="mt-0.5 text-xs text-muted-foreground">Used: {r.used}</p>
                    </div>
                  )}
                </div>
                <Button size="sm" variant="outline" disabled={running !== null} onClick={() => (info.free ? run(s) : setConfirm(s))} aria-label={`Test ${info.name}`}>
                  {running === s ? <Loader2 className="animate-spin" /> : <PlugZap />} Test
                </Button>
              </li>
            );
          })}
        </ul>
      </CardContent>
      <Dialog open={confirm !== null} onOpenChange={(o) => !o && setConfirm(null)}>
        <DialogContent title={confirm ? `Test ${TEST_INFO[confirm].name}?` : "Test"} description="This test uses part of a free allowance.">
          {confirm && <p className="text-sm">{TEST_INFO[confirm].cost}</p>}
          <div className="mt-6 flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="outline">Cancel</Button>
            </DialogClose>
            <Button variant="accent" onClick={() => confirm && run(confirm)}>
              Run test
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

// ─── Monthly limits ──────────────────────────────────────────────────────────────────────

type LimitKey = "google" | "jsearch" | "hunter" | "snov" | "serper";
const LIMIT_ROWS: { key: LimitKey; name: string; unit: string; service: string }[] = [
  { key: "google", name: "Google Places", unit: "requests", service: "Google Places" },
  { key: "jsearch", name: "JSearch", unit: "requests", service: "JSearch" },
  { key: "hunter", name: "Hunter", unit: "searches", service: "Hunter" },
  { key: "snov", name: "Snov.io", unit: "credits", service: "Snov.io" },
  { key: "serper", name: "Serper", unit: "searches", service: "Serper" },
];

interface LimitsResponse {
  limits: Record<LimitKey, number>;
  defaults: Record<LimitKey, number>;
  warnAt: number;
  blockAt: number;
}

export function LimitsEditor() {
  const { data, error, reload } = useApi<LimitsResponse>("/api/settings/limits");
  const usage = useApi<DashboardResponse>("/api/dashboard");
  const [draft, setDraft] = useState<Record<LimitKey, string> | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!data) return;
    const t = setTimeout(() => setDraft((d) => d ?? (Object.fromEntries(LIMIT_ROWS.map((r) => [r.key, String(data.limits[r.key])])) as Record<LimitKey, string>)));
    return () => clearTimeout(t);
  }, [data]);

  async function save() {
    if (!draft) return;
    setSaving(true);
    try {
      const body = Object.fromEntries(LIMIT_ROWS.map((r) => [r.key, Number(draft[r.key])]));
      await apiFetch("/api/settings/limits", { method: "PUT", body: JSON.stringify(body) });
      toast.success("Monthly limits saved");
      reload();
      usage.reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card id="limits" className="scroll-mt-24">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Gauge className="size-4 text-link" /> Monthly limits
        </CardTitle>
        <CardDescription>
          Set each limit at or below the provider&apos;s free allowance. At {Math.round((data?.warnAt ?? 0.8) * 100)} % the dashboard warns you; at {Math.round((data?.blockAt ?? 0.95) * 100)} % new searches are blocked.
          Counters reset on the 1st.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {error ? (
          <p className="text-sm text-danger">Could not load: {error}</p>
        ) : !data || !draft ? (
          <Skeleton className="h-48 rounded-xl" />
        ) : (
          <div className="space-y-3">
            {LIMIT_ROWS.map((r) => {
              const bar = usage.data?.usage.find((u) => u.service === r.service);
              return (
                <div key={r.key} className="grid items-center gap-2 sm:grid-cols-[10rem_8rem_1fr]">
                  <Label htmlFor={`lim-${r.key}`}>{r.name}</Label>
                  <Input id={`lim-${r.key}`} inputMode="numeric" value={draft[r.key]} onChange={(e) => setDraft({ ...draft, [r.key]: e.target.value.replace(/\D/g, "") })} />
                  <p className="text-xs text-muted-foreground">
                    {bar ? (bar.state === "error" ? "Usage: could not load" : `${bar.used} used this month`) : "…"} · default {data.defaults[r.key]} {r.unit}
                    {Number(draft[r.key]) !== data.defaults[r.key] && (
                      <button type="button" className="ml-2 inline-flex items-center gap-0.5 text-link hover:underline" onClick={() => setDraft({ ...draft, [r.key]: String(data.defaults[r.key]) })}>
                        <RotateCcw className="size-3" /> default
                      </button>
                    )}
                  </p>
                </div>
              );
            })}
            <Button onClick={save} disabled={saving} variant="accent">
              {saving ? <Loader2 className="animate-spin" /> : <Save />} Save limits
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ─── Property Agent Finder lists ──────────────────────────────────────────────────────────

const lines = (s: string) => s.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
const toDraft = (s: PropertySettings) => ({
  state: s.state,
  cities: s.cities.join("\n"),
  terms: s.terms.join("\n"),
  brokerages: s.brokerages.join("\n"),
  perRun: String(s.maxRequestsPerRun),
  daily: String(s.dailyRequestLimit),
});

export function PropertySettingsEditor() {
  const { data, error, reload } = useApi<{ settings: PropertySettings; defaults: PropertySettings }>("/api/property-agents/settings");
  const [draft, setDraft] = useState<{ state: string; cities: string; terms: string; brokerages: string; perRun: string; daily: string } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!data) return;
    const s = data.settings;
    const t = setTimeout(() => setDraft((d) => d ?? toDraft(s)));
    return () => clearTimeout(t);
  }, [data]);

  async function save() {
    if (!draft) return;
    setSaving(true);
    try {
      await apiFetch("/api/property-agents/settings", {
        method: "PUT",
        body: JSON.stringify({
          state: draft.state,
          cities: lines(draft.cities),
          terms: lines(draft.terms),
          brokerages: lines(draft.brokerages),
          maxRequestsPerRun: Number(draft.perRun) || 1,
          dailyRequestLimit: Number(draft.daily) || 0,
        }),
      });
      toast.success("Property Agent Finder settings saved");
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const area = "w-full rounded-xl border bg-background px-3 py-2 font-mono text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <Card id="property" className="scroll-mt-24">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Home className="size-4 text-link" /> Property Agent Finder
        </CardTitle>
        <CardDescription>One per line. Each Google search (a city and term, a next page or a smaller area) is one request. Offices of the large brokerages are marked “Review”.</CardDescription>
      </CardHeader>
      <CardContent>
        {error ? (
          <p className="text-sm text-danger">Could not load: {error}</p>
        ) : !draft || !data ? (
          <Skeleton className="h-48 rounded-xl" />
        ) : (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="pa-perrun">Max Google requests per search</Label>
                <Input id="pa-perrun" inputMode="numeric" value={draft.perRun} onChange={(e) => setDraft({ ...draft, perRun: e.target.value.replace(/\D/g, "").slice(0, 3) })} />
                <p className="text-xs text-muted-foreground">Default 10. You can lower it for one search before confirming.</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="pa-daily">Google requests per day (this tool)</Label>
                <Input id="pa-daily" inputMode="numeric" value={draft.daily} onChange={(e) => setDraft({ ...draft, daily: e.target.value.replace(/\D/g, "").slice(0, 4) })} />
                <p className="text-xs text-muted-foreground">Default 30. Resets at midnight Arizona time. The monthly Google limit above still applies.</p>
              </div>
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              <div className="space-y-2">
                <Label htmlFor="pa-state">State (2 letters)</Label>
                <Input id="pa-state" value={draft.state} maxLength={2} onChange={(e) => setDraft({ ...draft, state: e.target.value.toUpperCase() })} />
                <Label htmlFor="pa-cities" className="block pt-2">
                  Cities ({lines(draft.cities).length})
                </Label>
                <textarea id="pa-cities" rows={8} className={area} value={draft.cities} onChange={(e) => setDraft({ ...draft, cities: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="pa-terms">Search terms ({lines(draft.terms).length})</Label>
                <textarea id="pa-terms" rows={4} className={area} value={draft.terms} onChange={(e) => setDraft({ ...draft, terms: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="pa-brokerages">Large brokerages ({lines(draft.brokerages).length})</Label>
                <textarea id="pa-brokerages" rows={12} className={area} value={draft.brokerages} onChange={(e) => setDraft({ ...draft, brokerages: e.target.value })} />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={save} disabled={saving} variant="accent">
                {saving ? <Loader2 className="animate-spin" /> : <Save />} Save
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  setDraft(toDraft(data.defaults));
                }}
              >
                <RotateCcw /> Reset to defaults
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ─── Property Agent Finder seen list ─────────────────────────────────────────────────────

interface SeenResponse {
  seen: SeenStats;
  savedAgents: number;
  removed?: number;
}

export function SeenListEditor() {
  const { data, error, setData } = useApi<SeenResponse>("/api/property-agents/seen");
  const [busy, setBusy] = useState<"" | "recheck" | "reset">("");
  const [resetOpen, setResetOpen] = useState(false);
  const [typed, setTyped] = useState("");

  async function act(action: "recheck" | "reset") {
    setBusy(action);
    try {
      const r = await apiFetch<SeenResponse>("/api/property-agents/seen", { method: "POST", body: JSON.stringify(action === "reset" ? { action, confirm: typed } : { action }) });
      setData(r);
      toast.success(action === "reset" ? `Seen list emptied (${r.removed} entries). Saved agents were kept.` : `${r.removed} agents without email will be checked again when a search finds them.`);
      setResetOpen(false);
      setTyped("");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  const b = data?.seen.byResult;
  return (
    <Card id="seen" className="scroll-mt-24">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Eye className="size-4 text-link" /> Property Agent Finder — seen list
        </CardTitle>
        <CardDescription>Every Place ID a search has looked at, so no agent is shown twice — on any device, city or term. Only the Place ID is stored from Google.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error ? (
          <p className="text-sm text-danger">Could not load: {error}</p>
        ) : !data || !b ? (
          <Skeleton className="h-24 rounded-xl" />
        ) : (
          <>
            <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3 lg:grid-cols-6" data-testid="seen-stats">
              {(
                [
                  ["Seen", data.seen.total],
                  ["Shown", b.shown],
                  ["No email", b.no_email],
                  ["Website error", b.website_error],
                  ["Duplicate", b.duplicate],
                  ["Saved agents", data.savedAgents],
                ] as const
              ).map(([k, v]) => (
                <div key={k} className="rounded-xl border bg-muted/30 p-3">
                  <dt className="text-xs text-muted-foreground">{k}</dt>
                  <dd className="text-lg font-semibold tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
            <p className="text-xs text-muted-foreground">Website errors are tried again in later searches (2 more times). Agents without email are not checked again unless you press the button below.</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => act("recheck")} disabled={busy !== "" || b.no_email === 0}>
                {busy === "recheck" ? <Loader2 className="animate-spin" /> : <RefreshCw />} Re-check agents without email ({b.no_email})
              </Button>
              <Button variant="outline" className="text-danger" onClick={() => setResetOpen(true)} disabled={busy !== ""}>
                <Trash2 /> Reset seen list
              </Button>
            </div>
          </>
        )}
      </CardContent>
      <Dialog open={resetOpen} onOpenChange={(o) => (setResetOpen(o), o || setTyped(""))}>
        <DialogContent title="Reset the seen list?" description="This cannot be undone.">
          <div className="space-y-3 text-sm">
            <p className="rounded-xl border border-danger/30 bg-danger/8 p-3">
              All {data?.seen.total ?? 0} seen Place IDs are forgotten. Later searches may show agents you have already seen again, and will open their websites again. Your {data?.savedAgents ?? 0} saved agents, statuses and notes are <strong>not</strong> deleted.
            </p>
            <Label htmlFor="reset-typed">Type RESET to confirm</Label>
            <Input id="reset-typed" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
            <div className="flex justify-end gap-2 pt-2">
              <DialogClose asChild>
                <Button variant="outline">Cancel</Button>
              </DialogClose>
              <Button variant="accent" className="bg-danger" onClick={() => act("reset")} disabled={typed !== "RESET" || busy !== ""}>
                {busy === "reset" && <Loader2 className="animate-spin" />} Reset seen list
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

// ─── Email re-check (all tools, read-only) ─────────────────────────────────────────────────

const TOOL_LABEL: Record<RecheckReport["failing"][number]["tool"], string> = { agencies: "Agency Finder", jobs: "Job Finder", property: "Property Agent Finder" };

export function EmailRecheck() {
  const [report, setReport] = useState<RecheckReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    try {
      const r = await apiFetch<{ report: RecheckReport }>("/api/recheck");
      setReport(r.report);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card id="recheck" className="scroll-mt-24">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="size-4 text-link" /> Email re-check
        </CardTitle>
        <CardDescription>
          Lists saved agencies, job companies and agents whose email fails the new rules (own domain, brokerage or personal mailbox; no role, builder or tracker addresses; mail server). It
          only reads — nothing is changed until you approve. No Google, JSearch, Hunter or Snov.io request is made.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Button variant="outline" onClick={run} disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <RefreshCw />} {report ? "Check again" : "Check saved emails"}
        </Button>
        {error && <p className="rounded-xl border border-danger/30 bg-danger/8 p-3 text-sm text-danger">Could not check: {error}</p>}
        {report && (
          <div className="space-y-4" data-testid="recheck-report">
            <dl className="grid gap-2 text-sm sm:grid-cols-3">
              {(Object.keys(report.checked) as (keyof RecheckReport["checked"])[]).map((t) => (
                <div key={t} className="rounded-xl border bg-muted/30 p-3">
                  <dt className="text-xs text-muted-foreground">{TOOL_LABEL[t]}</dt>
                  <dd className="tabular-nums">
                    <strong className={report.checked[t].failing ? "text-danger" : undefined}>{report.checked[t].failing}</strong> failing of {report.checked[t].emails} emails ·{" "}
                    {report.checked[t].records} records
                  </dd>
                </div>
              ))}
            </dl>
            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Records you asked about</h4>
              <ul className="space-y-1 text-sm">
                {report.named.map((n) => (
                  <li key={n.query}>
                    <span className="font-medium">{n.query}:</span>{" "}
                    {n.matches.length ? (
                      n.matches.map((m) => (
                        <span key={`${m.tool}${m.id}${m.email}`} className="mr-3 inline-flex flex-wrap items-center gap-1">
                          <span className="break-all">{m.email}</span>
                          <Badge variant={m.ok ? "success" : "danger"}>{m.ok ? "passes" : "fails"}</Badge>
                          {m.reason && <span className="text-xs text-muted-foreground">{m.reason}</span>}
                          <span className="text-xs text-muted-foreground">({TOOL_LABEL[m.tool]})</span>
                        </span>
                      ))
                    ) : (
                      <span className="text-muted-foreground">not found in saved records</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
            {report.failing.length ? (
              <div className="-mx-6 overflow-x-auto px-6">
                <table className="w-full min-w-[720px] text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs text-muted-foreground">
                      <th className="py-2 pr-3">Tool</th>
                      <th className="py-2 pr-3">Record</th>
                      <th className="py-2 pr-3">Email</th>
                      <th className="py-2">Why it fails</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.failing.map((f) => (
                      <tr key={`${f.tool}${f.runId}${f.id}${f.email}${f.field}`} className="border-b align-top">
                        <td className="py-2 pr-3 text-muted-foreground">{TOOL_LABEL[f.tool]}</td>
                        <td className="py-2 pr-3">{f.name || f.id}</td>
                        <td className="break-all py-2 pr-3">
                          {f.email} <span className="text-xs text-muted-foreground">({f.field})</span>
                        </td>
                        <td className="py-2 text-muted-foreground">{f.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Every saved email passes the rules.</p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
