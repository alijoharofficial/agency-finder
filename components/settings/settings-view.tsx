"use client";
import { CheckCircle2, Coins, Database, Gauge, KeyRound, Loader2, ShieldAlert, ShieldCheck, XCircle, Zap } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/page-header";
import { JSearchCard, ProfileSection } from "./profile-section";
import { ConnectionTests, LimitsEditor, PropertySettingsEditor, SeenListEditor, EmailRecheck } from "./tools-settings";
import { Stagger, StaggerItem } from "@/components/stagger";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { CreditsResponse, ProviderStateInfo, StatusResponse, TestKeyResponse } from "@/lib/api-types";
import { apiFetch, useApi } from "@/lib/client";
import { cn } from "@/lib/utils";

function StatusPill({ ok, okText, badText, warn }: { ok: boolean; okText: string; badText: string; warn?: boolean }) {
  if (ok)
    return (
      <Badge variant="success">
        <CheckCircle2 /> {okText}
      </Badge>
    );
  return (
    <Badge variant={warn ? "warning" : "danger"}>
      {warn ? <ShieldAlert /> : <XCircle />} {badText}
    </Badge>
  );
}

export function SettingsView() {
  const { data, loading, reload } = useApi<StatusResponse>("/api/status");
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<TestKeyResponse | null>(null);

  async function testKey() {
    if (!window.confirm("Test the Google key? Cost: 1 Google request (1 result, IDs only), counted in your monthly limit.")) return;
    setTesting(true);
    try {
      const r = await apiFetch<TestKeyResponse>("/api/settings/test-key", { method: "POST" });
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
    <>
      <PageHeader title="Settings" description="Connections, monthly limits, Property Agent Finder lists and your Job Finder profile. Keys stay in Vercel environment variables and never reach the browser." />
      {loading && !data ? (
        <div className="grid gap-4 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-48 rounded-2xl" />
          ))}
        </div>
      ) : data ? (
        <Stagger className="grid gap-4 md:grid-cols-2">
          <StaggerItem>
            <Card className="h-full">
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2">
                    <KeyRound className="size-4 text-link" /> Google Places API
                  </CardTitle>
                  <StatusPill ok={data.placesKeyConnected} okText="Connected" badText="Not connected" warn />
                </div>
                <CardDescription>
                  {data.placesKeyConnected
                    ? "GOOGLE_PLACES_API_KEY is set. The key stays on the server and is never sent to the browser."
                    : "GOOGLE_PLACES_API_KEY is missing, so the app runs in demo mode with sample agencies."}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <Button onClick={testKey} disabled={testing || !data.placesKeyConnected} variant="outline">
                  {testing ? <Loader2 className="animate-spin" /> : <Zap />} Test API key
                </Button>
                <p className="text-xs text-muted-foreground">Cost: 1 Google request (1 result, IDs only), counted in your monthly limit. Failed requests are not counted.</p>
                {result && (
                  <p role="status" className={cn("rounded-xl p-3 text-sm", result.ok ? "bg-success/10 text-success" : "bg-danger/10 text-danger")}>
                    {result.message}
                  </p>
                )}
              </CardContent>
            </Card>
          </StaggerItem>

          <StaggerItem>
            <Card className="h-full">
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2">
                    <Database className="size-4 text-link" /> Database
                  </CardTitle>
                  {data.storage.persistent ? (
                    <StatusPill ok={data.storage.connected} okText="Upstash Redis connected" badText="Redis unreachable" />
                  ) : (
                    <Badge variant="warning">
                      <ShieldAlert /> Not persistent
                    </Badge>
                  )}
                </div>
                <CardDescription>
                  {data.storage.persistent
                    ? "Run history, lead statuses and usage counters are stored in Upstash Redis."
                    : "No KV_REST_API_URL / UPSTASH_REDIS_REST_URL set. Using in-memory storage: history, statuses and the monthly request counter reset when the server restarts. Connect Upstash Redis from the Vercel Marketplace to persist them."}
                </CardDescription>
              </CardHeader>
            </Card>
          </StaggerItem>

          <StaggerItem>
            <Card className="h-full">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Gauge className="size-4 text-link" /> Request limits
                </CardTitle>
                <CardDescription>Hard caps protect you from unexpected Google bills. Runs stop cleanly when a cap is reached. Change the monthly limit under Monthly limits below.</CardDescription>
              </CardHeader>
              <CardContent>
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  <Kv k="MAX_REQUESTS_PER_RUN" v={data.quota.maxPerRun} />
                  <Kv k="MAX_REQUESTS_PER_MONTH" v={data.quota.maxPerMonth} />
                  <Kv k={`Used in ${data.quota.month}`} v={data.quota.usedThisMonth} />
                  <Kv k="Free tier (est.)" v={data.quota.freeMonthly} />
                </dl>
              </CardContent>
            </Card>
          </StaggerItem>

          <StaggerItem>
            <Card className="h-full">
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2">
                    <ShieldCheck className="size-4 text-link" /> Security
                  </CardTitle>
                  <StatusPill ok={data.sessionSecretSet} okText="Session secret set" badText="Weak session secret" warn />
                </div>
                <CardDescription>
                  {data.sessionSecretSet
                    ? "Sessions are signed with SESSION_SECRET and last 30 days."
                    : "SESSION_SECRET is missing or shorter than 16 characters, so sessions are signed with a key derived from PORTAL_PASSWORD. Set a long random SESSION_SECRET in production."}
                </CardDescription>
              </CardHeader>
            </Card>
          </StaggerItem>
        </Stagger>
      ) : null}
      <div className="mt-8 grid gap-4 lg:grid-cols-2">
        <ConnectionTests />
        <LimitsEditor />
      </div>
      <section className="mt-4">
        <PropertySettingsEditor />
        <SeenListEditor />
        <EmailRecheck />
      </section>
      <ProviderSection />
      <section className="mt-8">
        <ProfileSection />
      </section>
    </>
  );
}

const PROVIDER_META: Record<ProviderStateInfo["provider"], { name: string; env: string; limitEnv: string; blurb: string; test: string }> = {
  serper: {
    name: "Serper",
    env: "SERPER_API_KEY",
    limitEnv: "SERPER_MONTHLY_LIMIT",
    blurb: "Google search results for LinkedIn profiles (name, title, profile URL). LinkedIn itself is never scraped.",
    test: "Uses 1 search.",
  },
  hunter: {
    name: "Hunter",
    env: "HUNTER_API_KEY",
    limitEnv: "HUNTER_MONTHLY_LIMIT",
    blurb: "Email Finder by name + domain, or one Domain Search filtered to executives in management/marketing.",
    test: "Free account check — no credit used.",
  },
  snov: {
    name: "Snov.io",
    env: "SNOV_CLIENT_ID + SNOV_CLIENT_SECRET",
    limitEnv: "SNOV_MONTHLY_LIMIT",
    blurb: "Email finder by name + domain (used when Hunter didn't return a verified email).",
    test: "Free balance check — no credit used.",
  },
};

function ProviderSection() {
  const { data, reload } = useApi<CreditsResponse>("/api/enrich/credits");
  return (
    <section className="mt-8 space-y-4" aria-labelledby="providers-heading">
      <div>
        <h2 id="providers-heading" className="flex items-center gap-2 text-lg font-semibold">
          <Coins className="size-4 text-link" /> Decision-maker providers
        </h2>
        <p className="text-sm text-muted-foreground">
          All optional — enrichment works with any subset. Credits are counted per calendar month and checked before every paid call.
          {data && !data.persistent && <span className="text-warning"> Without Upstash Redis the ledger resets when the server restarts.</span>}
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {(data?.providers ?? []).map((p) => (
          <ProviderCard key={p.provider} p={p} onTested={reload} />
        ))}
        {!data && Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-56 rounded-2xl" />)}
        <JSearchCard />
      </div>
    </section>
  );
}

function ProviderCard({ p, onTested }: { p: ProviderStateInfo; onTested: () => void }) {
  const meta = PROVIDER_META[p.provider];
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<TestKeyResponse | null>(null);
  const pct = p.limit ? Math.min(100, (100 * p.used) / p.limit) : 0;

  async function test() {
    if (p.provider === "serper" && !window.confirm("Test Serper? Cost: 1 Serper search from your monthly limit.")) return;
    setTesting(true);
    try {
      const r = await apiFetch<TestKeyResponse>("/api/settings/test-provider", { method: "POST", body: JSON.stringify({ provider: p.provider }) });
      setResult(r);
      if (r.ok) toast.success(r.message);
      else toast.error(r.message);
      onTested();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTesting(false);
    }
  }

  return (
    <Card className="h-full">
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle>{meta.name}</CardTitle>
          {p.unavailable ? (
            <Badge variant="danger">
              <XCircle /> Unavailable this month
            </Badge>
          ) : (
            <StatusPill ok={p.configured} okText="Connected" badText="Not connected" warn />
          )}
        </div>
        <CardDescription>{meta.blurb}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-1.5">
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>
              Credits used in {p.month}: <strong className="text-foreground tabular-nums">{p.used}</strong> / {p.limit}
            </span>
            <span className="tabular-nums">{p.left} left</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-muted">
            <div className={cn("h-full rounded-full", pct >= 90 ? "bg-danger" : "bg-gradient-to-r from-brand-accent to-brand-accent-2")} style={{ width: `${pct}%` }} />
          </div>
          <p className="font-mono text-[11px] text-muted-foreground">
            {meta.env} · {meta.limitEnv}={p.limit}
          </p>
        </div>
        {p.unavailable && <p className="rounded-xl bg-danger/10 p-2 text-xs text-danger">{p.unavailable.reason}</p>}
        <Button onClick={test} disabled={testing || !p.configured} variant="outline" size="sm">
          {testing ? <Loader2 className="animate-spin" /> : <Zap />} Test
        </Button>
        <p className="text-xs text-muted-foreground">{meta.test}</p>
        {result && (
          <p role="status" className={cn("rounded-xl p-2 text-xs", result.ok ? "bg-success/10 text-success" : "bg-danger/10 text-danger")}>
            {result.message}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function Kv({ k, v }: { k: string; v: number }) {
  return (
    <div className="rounded-xl border bg-muted/30 p-3">
      <dt className="truncate font-mono text-[11px] text-muted-foreground" title={k}>
        {k}
      </dt>
      <dd className="mt-1 text-lg font-semibold tabular-nums">{v}</dd>
    </div>
  );
}
