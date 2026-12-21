"use client";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";

export function Progress({ value, active, className, label }: { value: number; active?: boolean; className?: string; label?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div
      role="progressbar"
      aria-label={label ?? "Progress"}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(v)}
      className={cn("relative h-2.5 w-full overflow-hidden rounded-full bg-muted", className)}
    >
      <motion.div
        className="relative h-full overflow-hidden rounded-full bg-gradient-to-r from-brand-accent to-brand-accent-2"
        initial={false}
        animate={{ width: `${v}%` }}
        transition={{ type: "spring", stiffness: 60, damping: 18 }}
      >
        {active && <div className="absolute inset-0 animate-shimmer bg-gradient-to-r from-transparent via-white/50 to-transparent" />}
      </motion.div>
    </div>
  );
}
