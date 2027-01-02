import { z } from "zod";

export const dncAddSchema = z.object({
  values: z.array(z.string().trim().min(1).max(320)).min(1).max(500),
  reason: z.string().trim().max(200).default(""),
});
export const dncRemoveSchema = z.object({ ids: z.array(z.string().min(1).max(40)).min(1).max(1000) });
export const dncImportSchema = z.object({ csv: z.string().min(1).max(2_000_000), reason: z.string().trim().max(200).default("") });
export const dncPreviewSchema = z.object({ tool: z.enum(["agencies", "jobs", "property"]), runId: z.string().max(80).optional(), scope: z.enum(["ready", "all"]).default("ready") });
