import type { Provider } from "@/lib/types";

/** A provider call that failed. `fatal` = stop using this provider for the rest of the month. */
export class ProviderError extends Error {
  readonly fatal: boolean;
  constructor(public provider: Provider, public status: number, message: string) {
    super(message);
    this.name = "ProviderError";
    this.fatal = isFatalProviderError(status, message);
  }
}

/** 401/402/403/429 or "not available on your plan"-style answers disable the provider for the month. */
export function isFatalProviderError(status: number, message: string): boolean {
  if ([401, 402, 403, 429].includes(status)) return true;
  return /not available (?:on|for|in) your (?:plan|subscription)|upgrade your plan|plan (?:limit|does not)|insufficient (?:credits|balance)|no credits|quota|usage limit|limit (?:reached|exceeded)/i.test(message);
}

export async function readJson(res: Response): Promise<unknown> {
  const type = res.headers.get("content-type") ?? "";
  if (!type.includes("json")) return { text: (await res.text().catch(() => "")).slice(0, 200) };
  return res.json().catch(() => ({}));
}

export const TIMEOUT_MS = 15_000;
