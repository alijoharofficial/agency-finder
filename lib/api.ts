import "server-only";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { RunError } from "@/lib/pipeline/run";

export function jsonError(status: number, error: string, extra?: Record<string, unknown>) {
  return NextResponse.json({ ok: false, error, ...extra }, { status });
}

/**
 * Wrap a route handler so it ALWAYS answers JSON: validation / known errors get a helpful message,
 * anything else becomes `{ ok: false, error }` with status 500 (and is logged for Vercel).
 */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (err) {
      if (err instanceof ZodError) {
        const first = err.issues[0];
        const where = first?.path?.length ? `${first.path.join(".")}: ` : "";
        return jsonError(400, `Invalid input — ${where}${first?.message ?? "check the form"}`);
      }
      if (err instanceof RunError) {
        console.warn(`[api] ${err.status} ${err.message}`);
        return jsonError(err.status, err.message);
      }
      const req = args[0] instanceof Request ? args[0] : undefined;
      console.error(`[api] 500 ${req ? `${req.method} ${new URL(req.url).pathname}` : ""}`, err);
      return jsonError(500, (err as Error)?.message || "Unexpected server error");
    }
  };
}

export function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  return fwd?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
}
