"use client";
import { CheckCircle2, Gauge, Home, Loader2, PlugZap, RotateCcw, Save, XCircle } from "lucide-react";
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
import type { PropertySettings } from "@/lib/property/types";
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

export function PropertySettingsEditor() {
  const { data, error, reload } = useApi<{ settings: PropertySettings; defaults: PropertySettings }>("/api/property-agents/settings");
  const [draft, setDraft] = useState<{ state: string; cities: string; terms: string; brokerages: string } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!data) return;
    const s = data.settings;
    const t = setTimeout(() => setDraft((d) => d ?? { state: s.state, cities: s.cities.join("\n"), terms: s.terms.join("\n"), brokerages: s.brokerages.join("\n") }));
    return () => clearTimeout(t);
  }, [data]);

  async function save() {
    if (!draft) return;
    setSaving(true);
    try {
      await apiFetch("/api/property-agents/settings", {
        method: "PUT",
        body: JSON.stringify({ state: draft.state, cities: lines(draft.cities), terms: lines(draft.terms), brokerages: lines(draft.brokerages) }),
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
        <CardDescription>One per line. Each city × term is one Google request. Offices of the large brokerages are marked “Review”.</CardDescription>
      </CardHeader>
      <CardContent>
        {error ? (
          <p className="text-sm text-danger">Could not load: {error}</p>
        ) : !draft || !data ? (
          <Skeleton className="h-48 rounded-xl" />
        ) : (
          <div className="space-y-4">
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
                  const d = data.defaults;
                  setDraft({ state: d.state, cities: d.cities.join("\n"), terms: d.terms.join("\n"), brokerages: d.brokerages.join("\n") });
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
