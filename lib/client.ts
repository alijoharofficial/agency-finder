"use client";
import { useCallback, useEffect, useRef, useState } from "react";

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

export interface ApiFetchOptions extends RequestInit {
  /** Don't send the browser to /login on 401 — let the caller handle it. */
  noRedirect?: boolean;
  /** Abort after this many ms (default 75 s, longer than a batch's server time limit). */
  timeoutMs?: number;
}

/** fetch JSON from our API; throws ApiError with the server's message. Redirects to /login on 401 unless noRedirect. */
export async function apiFetch<T>(url: string, init?: ApiFetchOptions): Promise<T> {
  const { noRedirect, timeoutMs = 75_000, ...rest } = init ?? {};
  let res: Response;
  try {
    res = await fetch(url, {
      ...rest,
      credentials: "same-origin", // always send the session cookie
      headers: { "Content-Type": "application/json", ...(rest.headers ?? {}) },
      cache: "no-store",
      signal: rest.signal ?? AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    const name = (e as Error).name;
    if (name === "TimeoutError" || name === "AbortError") {
      throw new ApiError(`Request timed out after ${Math.round(timeoutMs / 1000)} s.`, 0);
    }
    throw new ApiError("Network error — check your connection.", 0);
  }
  if (res.status === 401 && noRedirect) {
    throw new ApiError("Not signed in (401) — your session may have expired. Sign in again.", 401);
  }
  if (res.status === 401 && typeof window !== "undefined" && !url.includes("/api/auth/")) {
    // Full reload on purpose: drops all client state after the session expired.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
    throw new ApiError("Session expired — please sign in again.", 401);
  }
  // Only parse JSON when the server says it is JSON. Platform errors (e.g. a Vercel 504
  // timeout page) are HTML/text — show their first line instead of a JSON parse error.
  const type = res.headers.get("content-type") ?? "";
  let data: unknown = {};
  let text = "";
  if (type.includes("application/json")) {
    try {
      data = await res.json();
    } catch {
      throw new ApiError(`Server sent invalid JSON (HTTP ${res.status}).`, res.status);
    }
  } else {
    text = (await res.text().catch(() => "")).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
  }
  if (!res.ok) {
    const fallback =
      res.status === 504 ? "the server took too long (Vercel function timeout)" : text || `request failed (HTTP ${res.status})`;
    const msg = (data as { error?: string }).error ?? fallback;
    throw new ApiError(res.status >= 500 ? `Server error ${res.status}: ${msg}` : msg, res.status);
  }
  if (!type.includes("application/json")) {
    throw new ApiError(`Unexpected response from server (HTTP ${res.status}, ${type || "no content type"}): ${text || "empty body"}`, res.status);
  }
  return data as T;
}

export function useApi<T>(url: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(url));
  const mounted = useRef(true);

  const reload = useCallback(async () => {
    if (!url) return;
    setLoading(true);
    try {
      const d = await apiFetch<T>(url);
      if (mounted.current) {
        setData(d);
        setError(null);
      }
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [url]);

  useEffect(() => {
    mounted.current = true;
    if (url) {
      apiFetch<T>(url)
        .then((d) => {
          if (!mounted.current) return;
          setData(d);
          setError(null);
        })
        .catch((e: Error) => mounted.current && setError(e.message))
        .finally(() => mounted.current && setLoading(false));
    }
    return () => {
      mounted.current = false;
    };
  }, [url]);

  return { data, error, loading, reload, setData };
}

export function downloadUrl(runId: string, format: "xlsx" | "csv", opts: { view?: "email" | "noEmail"; onlyEmail?: boolean; verifiedOnly?: boolean; ids?: string[] } = {}) {
  const q = new URLSearchParams({ format });
  if (opts.view) q.set("view", opts.view);
  if (opts.onlyEmail) q.set("onlyEmail", "1");
  if (opts.verifiedOnly) q.set("verifiedOnly", "1");
  if (opts.ids?.length) q.set("ids", opts.ids.join(","));
  return `/api/runs/${runId}/export?${q}`;
}
