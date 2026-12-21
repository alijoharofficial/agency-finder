import "server-only";
import { promises as dns } from "node:dns";

/**
 * true  → domain has MX records
 * false → domain does not exist or has no MX
 * null  → lookup failed for another reason (timeout, resolver error) — treat as unknown
 */
export async function checkMx(domain: string, timeoutMs = 5000): Promise<boolean | null> {
  try {
    const records = await Promise.race([
      dns.resolveMx(domain),
      new Promise<never>((_, rej) => setTimeout(() => rej(Object.assign(new Error("timeout"), { code: "ETIMEOUT" })), timeoutMs)),
    ]);
    return records.some((r) => r.exchange && r.exchange !== ".");
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOTFOUND" || code === "ENODATA" || code === "NXDOMAIN") return false;
    return null;
  }
}
