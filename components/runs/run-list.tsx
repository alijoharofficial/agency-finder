"use client";
import { motion } from "framer-motion";
import { ChevronRight, FileSpreadsheet, FileText, MapPin } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { downloadUrl } from "@/lib/client";
import type { RunSummary } from "@/lib/types";
import { formatDate, formatNumber } from "@/lib/utils";
import { RunStatusBadge } from "./run-status-badge";

export function RunRow({ run, index = 0, showDownloads = false }: { run: RunSummary; index?: number; showDownloads?: boolean }) {
  const p = run.params;
  return (
    <motion.li
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.04 }}
      className="group relative flex flex-col gap-3 rounded-xl border bg-card p-4 transition-all hover:-translate-y-0.5 hover:border-ring/40 hover:shadow-md sm:flex-row sm:items-center"
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/agencies/${run.id}`} className="font-medium after:absolute after:inset-0 after:content-[''] focus-visible:outline-none">
            {formatDate(run.createdAt)}
          </Link>
          <RunStatusBadge run={run} />
          {run.demo && <Badge variant="violet">Demo</Badge>}
        </div>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <MapPin className="size-3.5" aria-hidden /> {p.center.lat.toFixed(4)}, {p.center.lng.toFixed(4)}
          </span>
          <span>{p.radiusMiles} mi radius</span>
          <span>{p.keywords.length} keywords</span>
          {!run.demo && <span>{run.requestsUsed} requests</span>}
        </p>
      </div>
      <div className="flex items-center gap-5 text-sm">
        <div className="text-right">
          <p className="font-semibold tabular-nums">{formatNumber(run.counts.kept)}</p>
          <p className="text-xs text-muted-foreground">agencies</p>
        </div>
        <div className="text-right">
          <p className="font-semibold tabular-nums text-success">{formatNumber(run.counts.withEmail)}</p>
          <p className="text-xs text-muted-foreground">with email</p>
        </div>
        {showDownloads ? (
          <div className="relative z-10 flex gap-1.5">
            <Button asChild size="sm" variant="outline" aria-label="Download Excel">
              <a href={downloadUrl(run.id, "xlsx")} download>
                <FileSpreadsheet /> .xlsx
              </a>
            </Button>
            <Button asChild size="sm" variant="outline" aria-label="Download CSV">
              <a href={downloadUrl(run.id, "csv")} download>
                <FileText /> .csv
              </a>
            </Button>
          </div>
        ) : (
          <ChevronRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden />
        )}
      </div>
    </motion.li>
  );
}
