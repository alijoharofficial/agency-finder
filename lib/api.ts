import "server-only";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { RunError } from "@/lib/pipeline/run";

export function jsonError(status: number, error: string, extra?: Record<string, unknown>) {
  return NextResponse.json({ error, ...extra }, { status });
}

/** Wrap a route handler: turns validation / known errors into JSON with a helpful message. */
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
      console.error("[api] unhandled error", err);
      return jsonError(500, (err as Error).message || "Unexpected server error");
    }
  };
}

export function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  return fwd?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
}
