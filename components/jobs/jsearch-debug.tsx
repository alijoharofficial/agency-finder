"use client";
import { Bug, ExternalLink, Loader2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { apiFetch } from "@/lib/client";
import { cn } from "@/lib/utils";

interface DebugResult {
  ok: boolean;
  message: string;
  endpoint: string;
  url: string;
  params: Record<string, string>;
  diagnostics: {
    httpStatus: number;
    topLevelKeys: string[];
    status: unknown;
    dataLength: number | null;
    firstJobKeys: string[];
    mappedFields: Record<string, boolean> | null;
    bodyType: string;
  } | null;
  error?: string;
  runId?: string;
  result?: { jobsReturned: number; kept: number; filteredOut: number; companies: number };
  usage: { used: number; limit: number; left: number };
}

/**
 * Admin debug: one real request, exactly the RapidAPI playground one. Shows only the response's
 * shape — the API key and request headers never leave the server.
 */
export function JSearchDebugCard({ configured, onDone }: { configured: boolean; onDone?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<DebugResult | null>(null);

  async function test() {
    if (!window.confirm("Send 1 real JSearch request (uses 1 of your monthly requests)?")) return;
    setBusy(true);
    try {
      const r = await apiFetch<DebugResult>("/api/jobs/test", { method: "POST" });
      setRes(r);
      if (r.ok) toast.success(r.message);
      else toast.error(r.message, { duration: 10000 });
      onDone?.();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const d = res?.diagnostics;
  const rows: [string, React.ReactNode][] = d
    ? [
        ["HTTP status", <Badge key="s" variant={d.httpStatus === 200 ? "success" : "danger"}>{d.httpStatus}</Badge>],
        ["Top-level keys", d.topLevelKeys.length ? d.topLevelKeys.join(", ") : `— (${d.bodyType})`],
        ["status field", <Badge key="st" variant={d.status === "OK" ? "success" : "danger"}>{JSON.stringify(d.status)}</Badge>],
        ["data length", d.dataLength === null ? <span key="dl" className="text-danger">no data array</span> : d.dataLength],
        ["First job keys", d.firstJobKeys.length ? d.firstJobKeys.join(", ") : "—"],
        [
          "Mapped fields",
          d.mappedFields ? (
            <span key="mf" className="flex flex-wrap gap-1">
              {Object.entries(d.mappedFields).map(([k, ok]) => (
                <Badge key={k} variant={ok ? "success" : "outline"} className="font-mono" title={ok ? "found in the first job" : "empty in the first job"}>
                  {ok ? "✓" : "–"} {k}
                </Badge>
              ))}
            </span>
          ) : (
            "—"
          ),
        ],
      ]
    : [];

  return (
    <Card className="mt-4 border-dashed">
      <CardHeader className="flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Bug className="size-4 text-link" /> JSearch debug <Badge variant="outline">admin</Badge>
          </CardTitle>
          <CardDescription className="mt-1">
            Sends exactly the RapidAPI playground request once and shows the response&apos;s shape. The API key and headers are never shown or logged. The response is saved
            as a one-search run you can open and re-process.
          </CardDescription>
        </div>
        <Button variant="outline" onClick={test} disabled={busy || !configured} title={configured ? undefined : "JSEARCH_API_KEY is not set"}>
          {busy ? <Loader2 className="animate-spin" /> : <Bug />} Test 1 request
        </Button>
      </CardHeader>
      {res && (
        <CardContent className="space-y-4 text-sm">
          <p className={cn("rounded-xl p-3", res.ok ? "bg-success/10 text-success" : "bg-danger/10 text-danger")}>{res.message}</p>
          <div>
            <p className="mb-1 text-xs font-medium text-muted-foreground">Request (GET {res.endpoint})</p>
            <p className="break-all rounded-lg bg-muted/50 p-2 font-mono text-xs">{res.url}</p>
          </div>
          {d && (
            <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[10rem_1fr]">
              {rows.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd className="break-words font-mono text-xs leading-5">{v}</dd>
                </div>
              ))}
            </dl>
          )}
          {res.result && (
            <p className="text-muted-foreground">
              Pipeline: <strong className="text-foreground">{res.result.jobsReturned}</strong> returned → <strong className="text-foreground">{res.result.kept}</strong> kept,{" "}
              {res.result.filteredOut} filtered out, {res.result.companies} companies · {res.usage.used} of {res.usage.limit} requests used.
            </p>
          )}
          {res.runId && (
            <Button asChild variant="ghost" size="sm">
              <Link href={`/jobs/${res.runId}`}>
                Open this test run <ExternalLink />
              </Link>
            </Button>
          )}
        </CardContent>
      )}
    </Card>
  );
}
