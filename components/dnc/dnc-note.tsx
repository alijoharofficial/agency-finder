"use client";
import { Ban } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/client";

/** "Do Not Contact removes N" next to an export button (only shown when something matches). */
export function DncNote({ tool, runId }: { tool: "agencies" | "jobs"; runId: string }) {
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    apiFetch<{ removed: number }>(`/api/dnc/preview?tool=${tool}&runId=${encodeURIComponent(runId)}`)
      .then((r) => live && setN(r.removed))
      .catch(() => live && setN(null));
    return () => {
      live = false;
    };
  }, [tool, runId]);
  if (!n) return null;
  return (
    <Link href="/do-not-contact" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
      <Ban className="size-3" /> Do Not Contact removes {n} from the export
    </Link>
  );
}
