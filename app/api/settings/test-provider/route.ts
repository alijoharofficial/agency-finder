import { NextResponse } from "next/server";
import { z } from "zod";
import { handle } from "@/lib/api";
import type { TestKeyResponse } from "@/lib/api-types";
import { markUnavailable, providerConfigured, refundCredits, reserveCredits } from "@/lib/enrich/ledger";
import { ProviderError } from "@/lib/enrich/providers/common";
import { hunterAccount } from "@/lib/enrich/providers/hunter";
import { serperRaw } from "@/lib/enrich/providers/serper";
import { snovBalance } from "@/lib/enrich/providers/snov";
import { PROVIDERS } from "@/lib/types";

const schema = z.object({ provider: z.enum(PROVIDERS) });
const ENV: Record<(typeof PROVIDERS)[number], string> = {
  hunter: "HUNTER_API_KEY",
  snov: "SNOV_CLIENT_ID and SNOV_CLIENT_SECRET",
  serper: "SERPER_API_KEY",
};

/** Test a provider's credentials. Hunter and Snov.io use free account calls; Serper spends 1 search. */
export const POST = handle(async (req: Request) => {
  const { provider } = schema.parse(await req.json().catch(() => ({})));
  if (!providerConfigured(provider)) {
    return NextResponse.json({ ok: false, message: `${ENV[provider]} not set.` } satisfies TestKeyResponse);
  }
  try {
    let message: string;
    if (provider === "hunter") message = await hunterAccount();
    else if (provider === "snov") message = await snovBalance();
    else {
      if (!(await reserveCredits("serper", 1))) {
        return NextResponse.json({ ok: false, message: "SERPER_MONTHLY_LIMIT reached or Serper unavailable this month — test skipped." } satisfies TestKeyResponse);
      }
      try {
        await serperRaw("digital marketing agency kuala lumpur", 1);
      } catch (e) {
        await refundCredits("serper", 1);
        throw e;
      }
      message = "Serper key works (1 search used).";
    }
    return NextResponse.json({ ok: true, message } satisfies TestKeyResponse);
  } catch (err) {
    const msg = (err as Error).message;
    if (err instanceof ProviderError && err.fatal) await markUnavailable(provider, msg);
    return NextResponse.json({ ok: false, message: msg } satisfies TestKeyResponse);
  }
});
