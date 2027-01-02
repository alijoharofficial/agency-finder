import { z } from "zod";
import { JSEARCH_EMPLOYMENT_TYPES } from "./jsearch-types";
import { DATE_POSTED, JOB_TYPES, WORK_SETUPS } from "./types";

const lines = (max: number, each = 120) => z.array(z.string().trim().min(1).max(each)).max(max);

export const createJobRunSchema = z.object({
  keywords: lines(40),
  remoteQueries: lines(10),
  datePosted: z.enum(DATE_POSTED).default("month"),
  /** JSearch employment_types; empty = any (not sent). */
  employmentTypes: z.array(z.enum(JSEARCH_EMPLOYMENT_TYPES)).max(4).optional(),
});

export const enrichCompanySchema = z.object({
  companyId: z.string().min(1).max(200),
  includeBigBrand: z.boolean().optional(),
  /** Use Hunter / Snov.io credits for this company (a separate, confirmed click). */
  useCredits: z.boolean().optional(),
});

export const profileSchema = z.object({
  name: z.string().trim().min(1).max(60),
  targetTitles: lines(40),
  minMonthlyPay: z.number().int().min(0).max(1_000_000),
  areas: lines(60, 60),
  workSetups: z.array(z.enum(WORK_SETUPS)).min(1),
  jobTypes: z.array(z.enum(JOB_TYPES)).min(1),
  availability: z.string().trim().max(80),
  keywords: lines(40),
  remoteQueries: lines(10),
  bigBrands: lines(100, 60),
  nextSteps: lines(12, 120),
});

export const jobExportSchema = z.object({ format: z.enum(["xlsx", "emails"]).default("xlsx") });
