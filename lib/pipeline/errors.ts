import "server-only";
import { getStore } from "@/lib/storage";

export class RunError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

/** "Run not found", with the likely cause when runs live in per-instance memory. */
export function notFound(): RunError {
  const hint =
    getStore().kind === "memory"
      ? " Without Upstash Redis, runs are kept in one server instance's memory and another instance can't see them — connect Upstash Redis (see Settings)."
      : "";
  return new RunError(`Run not found.${hint}`, 404);
}
