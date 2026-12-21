"use client";
import { useCallback, useEffect, useRef, useState } from "react";

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

/** fetch JSON from our API; throws ApiError with the server's message. Redirects to /login on 401. */
export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
      cache: "no-store",
    });
  } catch {
    throw new ApiError("Network error — check your connection.", 0);
  }
  if (res.status === 401 && typeof window !== "undefined" && !url.includes("/api/auth/")) {
    // Full reload on purpose: drops all client state after the session expired.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
    throw new ApiError("Session expired — please sign in again.", 401);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError((data as { error?: string }).error ?? `Request failed (${res.status})`, res.status);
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

export function downloadUrl(runId: string, format: "xlsx" | "csv", opts: { onlyEmail?: boolean; ids?: string[] } = {}) {
  const q = new URLSearchParams({ format });
  if (opts.onlyEmail) q.set("onlyEmail", "1");
  if (opts.ids?.length) q.set("ids", opts.ids.join(","));
  return `/api/runs/${runId}/export?${q}`;
}
