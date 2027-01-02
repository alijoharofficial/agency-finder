import { z } from "zod";
import { LEAD_STATUSES } from "@/lib/types";

export const runParamsSchema = z.object({
  center: z.object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
  }),
  radiusMiles: z.number().min(1).max(25),
  keywords: z
    .array(z.string().trim().min(2, "Keyword too short").max(80, "Keyword too long"))
    .min(1, "Add at least one keyword")
    .max(20, "At most 20 keywords")
    .transform((k) => [...new Set(k.map((x) => x.replace(/\s+/g, " ")))]),
  scanWebsites: z.boolean().default(true),
  skipPrevious: z.boolean().default(true),
  maxPages: z.number().int().min(1).max(3).default(1),
  cellKm: z.number().min(1).max(10).default(3),
});

export const loginSchema = z.object({
  password: z.string().min(1, "Enter the password").max(200),
});

export const statusSchema = z.object({
  status: z.enum(LEAD_STATUSES),
});

export const exportQuerySchema = z.object({
  format: z.enum(["xlsx", "csv"]).default("xlsx"),
  /** "email" (default in the app): rows with a valid email; "noEmail": the rest. Old links without it export as before. */
  view: z.enum(["email", "noEmail"]).optional(),
  onlyEmail: z
    .enum(["0", "1", "true", "false"])
    .optional()
    .transform((v) => v === "1" || v === "true"),
  verifiedOnly: z
    .enum(["0", "1", "true", "false"])
    .optional()
    .transform((v) => v === "1" || v === "true"),
  ids: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(",").filter(Boolean).slice(0, 5000) : undefined)),
});

export const startJobSchema = z.object({
  kind: z.enum(["scan", "enrich"]),
  limit: z.number().int().min(1).max(500).optional(),
});
