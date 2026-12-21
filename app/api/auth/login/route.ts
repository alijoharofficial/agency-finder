import { NextResponse } from "next/server";
import { clientIp, handle, jsonError } from "@/lib/api";
import { createSessionToken, safeEqual, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth/session";
import { config } from "@/lib/config";
import { loginSchema } from "@/lib/schemas";
import { getStore } from "@/lib/storage";

export const POST = handle(async (req: Request) => {
  const store = getStore();
  const limit = await store.rateLimit(`login:${clientIp(req)}`, 5, 15 * 60);
  if (!limit.ok) {
    return jsonError(429, `Too many attempts. Try again in ${Math.ceil(limit.retryAfter / 60)} min.`);
  }
  const expected = config.portalPassword;
  if (!expected) {
    return jsonError(500, "PORTAL_PASSWORD is not configured on the server. Add it to your environment variables.");
  }
  const { password } = loginSchema.parse(await req.json().catch(() => ({})));
  if (!safeEqual(password, expected)) {
    await new Promise((r) => setTimeout(r, 400));
    return jsonError(401, "Incorrect password");
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, await createSessionToken(), sessionCookieOptions);
  return res;
});
