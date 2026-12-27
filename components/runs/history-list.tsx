"use client";
import { History, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import type { RunsResponse } from "@/lib/api-types";
import { useApi } from "@/lib/client";
import { RunRow } from "./run-list";

export function HistoryList() {
  const { data, loading, error } = useApi<RunsResponse>("/api/runs");
  const [q, setQ] = useState("");
  const runs = useMemo(() => {
    const all = data?.runs ?? [];
    const s = q.trim().toLowerCase();
    if (!s) return all;
    return all.filter((r) => `${r.id} ${r.params.keywords.join(" ")} ${r.params.center.lat},${r.params.center.lng}`.toLowerCase().includes(s));
  }, [data, q]);

  return (
    <>
      <PageHeader
        title="History"
        description="Every run, with its centre, radius and counts. Re-download Excel or CSV at any time."
        actions={
          <Button asChild>
            <Link href="/agencies/new">
              <Plus /> New search
            </Link>
          </Button>
        }
      />
      <Card>
        <CardContent className="space-y-4 p-5">
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by keyword or run id" className="pl-9" aria-label="Filter runs" />
          </div>
          {error && <p className="text-sm text-danger">{error}</p>}
          {loading && !data ? (
            <div className="space-y-2">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-20 rounded-xl" />
              ))}
            </div>
          ) : runs.length ? (
            <ul className="space-y-2">
              {runs.map((r, i) => (
                <RunRow key={r.id} run={r} index={i} showDownloads />
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={History}
              title={q ? "No runs match" : "No runs yet"}
              description={q ? "Try another filter." : "Your searches will be listed here."}
              action={
                !q && (
                  <Button asChild>
                    <Link href="/agencies/new">Start a search</Link>
                  </Button>
                )
              }
            />
          )}
        </CardContent>
      </Card>
    </>
  );
}
