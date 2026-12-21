// Used by proxy.ts and route handlers (Node runtime). Do not import from client components.
import { jwtVerify, SignJWT } from "jose";

export const SESSION_COOKIE = "t24_session";
export const SESSION_MAX_AGE_S = 60 * 60 * 24 * 30; // 30 days

let cachedKey: { source: string; key: Uint8Array } | null = null;

/**
 * Signing key from SESSION_SECRET. If it is missing, a key is derived from PORTAL_PASSWORD
 * so the app still works (Settings shows a warning) — set SESSION_SECRET in production.
 */
async function getKey(): Promise<Uint8Array> {
  const secret = process.env.SESSION_SECRET;
  const source = secret && secret.length >= 16 ? `s:${secret}` : `p:${process.env.PORTAL_PASSWORD ?? ""}`;
  if (cachedKey?.source === source) return cachedKey.key;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`tech24-agency-finder|${source}`));
  cachedKey = { source, key: new Uint8Array(digest) };
  return cachedKey.key;
}

export function hasStrongSessionSecret() {
  return (process.env.SESSION_SECRET?.length ?? 0) >= 16;
}

export async function createSessionToken(): Promise<string> {
  return new SignJWT({ sub: "owner" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_S}s`)
    .setIssuer("tech24-agency-finder")
    .sign(await getKey());
}

export async function verifySessionToken(token: string | undefined): Promise<boolean> {
  if (!token) return false;
  try {
    await jwtVerify(token, await getKey(), { issuer: "tech24-agency-finder", algorithms: ["HS256"] });
    return true;
  } catch {
    return false;
  }
}

/** Constant-time string comparison. */
export function safeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  const len = Math.max(ea.length, eb.length);
  for (let i = 0; i < len; i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

export const sessionCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: SESSION_MAX_AGE_S,
};
