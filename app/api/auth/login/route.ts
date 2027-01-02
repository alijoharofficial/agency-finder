import { NextResponse } from "next/server";
import { clientIp, handle, jsonError } from "@/lib/api";
import { createSessionToken, safeEqual, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth/session";
import { config } from "@/lib/config";
import { loginSchema } from "@/lib/schemas";
import { getStore } from "@/lib/storage";

/** Account-wide: this many wrong passwords from any mix of IPs locks sign-in for the window (stops spread-out guessing). */
const ACCOUNT_FAIL_LIMIT = 30;
const ACCOUNT_FAIL_KEY = "auth:failed:all";
const WINDOW_S = 15 * 60;

export const POST = handle(async (req: Request) => {
  const store = getStore();
  const limit = await store.rateLimit(`login:${clientIp(req)}`, 5, WINDOW_S);
  if (!limit.ok) {
    return jsonError(429, `Too many attempts. Try again in ${Math.ceil(limit.retryAfter / 60)} min.`);
  }
  if (Number((await store.getJson<number>(ACCOUNT_FAIL_KEY)) ?? 0) >= ACCOUNT_FAIL_LIMIT) {
    return jsonError(429, "Sign-in is paused for 15 minutes after too many wrong passwords. Try again later.");
  }
  const expected = config.portalPassword;
  if (!expected) {
    return jsonError(500, "PORTAL_PASSWORD is not configured on the server. Add it to your environment variables.");
  }
  const { password } = loginSchema.parse(await req.json().catch(() => ({})));
  if (!safeEqual(password, expected)) {
    await store.incrKey(ACCOUNT_FAIL_KEY, 1, WINDOW_S);
    await new Promise((r) => setTimeout(r, 400));
    return jsonError(401, "Incorrect password");
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, await createSessionToken(), sessionCookieOptions);
  return res;
});
