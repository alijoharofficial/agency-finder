"use client";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import type { ExportEntryInfo } from "@/lib/api-types";
import { useApi } from "@/lib/client";
import { ExportList, ExportListSkeleton } from "./home";

export function ExportsView() {
  const { data, error } = useApi<{ exports: ExportEntryInfo[] }>("/api/exports");
  return (
    <>
      <PageHeader title="Exports" description="Every sheet you downloaded from Agency Finder, Job Finder and Property Agent Finder (last 30). Downloading again rebuilds the file from saved data, with the current Do Not Contact list applied." />
      {error && <p className="mb-6 rounded-xl border border-danger/30 bg-danger/8 p-4 text-sm text-danger">{error}</p>}
      <Card>
        <CardContent className="p-5">{data ? <ExportList items={data.exports} /> : <ExportListSkeleton />}</CardContent>
      </Card>
    </>
  );
}
