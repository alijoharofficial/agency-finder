import { z } from "zod";
import { PROPERTY_STATUSES } from "./types";

const list = (max: number, len = 60) => z.array(z.string().trim().min(1).max(len)).min(1).max(max);

export const propertySearchSchema = z.object({
  cities: list(20),
  terms: list(6),
  limit: z.coerce.number().int(),
  maxRequests: z.coerce.number().int().min(1).max(100).optional(),
  confirmed: z.boolean().default(false),
});

export const propertyEstimateSchema = z.object({
  maxRequests: z.coerce.number().int().min(1).max(100).optional(),
});

export const seenActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("recheck") }),
  z.object({ action: z.literal("reset"), confirm: z.string() }),
]);

export const agentPatchSchema = z.object({
  ids: z.array(z.string().min(1).max(300)).min(1).max(500),
  patch: z
    .object({
      status: z.enum(PROPERTY_STATUSES).optional(),
      licenceChecked: z.boolean().optional(),
      listingSeen: z.boolean().optional(),
      notes: z.string().max(2000).optional(),
    })
    .refine((p) => Object.keys(p).length > 0, "Nothing to change"),
});

export const propertySettingsSchema = z.object({
  state: z.string().trim().length(2).toUpperCase(),
  cities: list(30),
  terms: list(10),
  brokerages: z.array(z.string().trim().min(1).max(60)).max(100),
  maxRequestsPerRun: z.coerce.number().int().min(1).max(100).default(10),
  dailyRequestLimit: z.coerce.number().int().min(0).max(5000).default(30),
});

export const propertyExportSchema = z.object({
  scope: z.enum(["run", "all"]).default("all"),
  runId: z.string().max(60).optional(),
  ids: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(",").filter(Boolean).slice(0, 2000) : undefined)),
});
