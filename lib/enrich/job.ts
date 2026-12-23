import "server-only";
import type { Agency, Run } from "@/lib/types";
import { RunError } from "@/lib/pipeline/errors";

// Placeholder until decision-maker enrichment lands (Part C).
export function buildEnrichQueue(_run: Run, _places: Agency[], _limit: number): string[] {
  throw new RunError("Decision-maker enrichment is not available yet.", 501);
}

export async function stepEnrichJob(_run: Run, _deadline: number): Promise<Agency[]> {
  throw new RunError("Decision-maker enrichment is not available yet.", 501);
}
