import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import type { CreditsResponse } from "@/lib/api-types";
import { allProviderStates } from "@/lib/enrich/ledger";
import { getStore } from "@/lib/storage";

/** Credits used / left this month per enrichment provider. Never exposes keys. */
export const GET = handle(async () => {
  const providers = await allProviderStates();
  return NextResponse.json({ ok: true, providers, persistent: getStore().kind === "redis" } satisfies CreditsResponse);
});
