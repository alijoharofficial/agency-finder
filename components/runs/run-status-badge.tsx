import { CheckCircle2, CircleStop, Loader2, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { RunSummary } from "@/lib/types";
import { STAGE_LABEL } from "@/lib/types";

export function RunStatusBadge({ run }: { run: Pick<RunSummary, "status" | "stage" | "capHit"> }) {
  if (run.status === "running")
    return (
      <Badge variant="accent">
        <Loader2 className="animate-spin" /> {STAGE_LABEL[run.stage]}
      </Badge>
    );
  if (run.status === "error")
    return (
      <Badge variant="danger">
        <TriangleAlert /> Error
      </Badge>
    );
  if (run.status === "stopped")
    return (
      <Badge variant="warning">
        <CircleStop /> Stopped
      </Badge>
    );
  return (
    <Badge variant="success">
      <CheckCircle2 /> {run.capHit ? "Done (cap hit)" : "Done"}
    </Badge>
  );
}
