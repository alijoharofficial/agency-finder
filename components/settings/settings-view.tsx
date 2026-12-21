"use client";
import { CheckCircle2, Database, Gauge, KeyRound, Loader2, ShieldAlert, ShieldCheck, XCircle, Zap } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/page-header";
import { Stagger, StaggerItem } from "@/components/stagger";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { StatusResponse, TestKeyResponse } from "@/lib/api-types";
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
      <PageHeader title="Settings" description="Connection status and safety limits. Values come from environment variables." />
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
                <p className="text-xs text-muted-foreground">Makes 1 minimal Text Search request (counted toward your monthly cap).</p>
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
                <CardDescription>Hard caps protect you from unexpected Google bills. Runs stop cleanly when a cap is reached.</CardDescription>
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
    </>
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
