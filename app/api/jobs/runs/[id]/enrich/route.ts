import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { enrichJobCompany } from "@/lib/jobs/pipeline";
import { enrichCompanySchema } from "@/lib/jobs/schemas";

export const maxDuration = 60;

/** Enrich one company (the client loops for "Enrich all"). */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/jobs/runs/[id]/enrich">) => {
  const { id } = await ctx.params;
  const { companyId, includeBigBrand, useCredits } = enrichCompanySchema.parse(await req.json().catch(() => ({})));
  const company = await enrichJobCompany(id, companyId, { includeBigBrand, useCredits });
  return NextResponse.json({ ok: true, company });
});
