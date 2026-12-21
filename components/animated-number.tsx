"use client";
import { animate, useInView, useReducedMotion } from "framer-motion";
import { useEffect, useRef } from "react";

/** Counts up to `value` when visible; respects reduced motion. */
export function AnimatedNumber({ value, className, decimals = 0 }: { value: number; className?: string; decimals?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const reduce = useReducedMotion();
  const from = useRef(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fmt = (v: number) =>
      new Intl.NumberFormat("en-MY", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(v);
    if (reduce || !inView) {
      el.textContent = fmt(value);
      from.current = value;
      return;
    }
    const controls = animate(from.current, value, {
      duration: 0.9,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (v) => (el.textContent = fmt(v)),
    });
    from.current = value;
    return () => controls.stop();
  }, [value, inView, reduce, decimals]);

  return (
    <span ref={ref} className={className} aria-live="polite">
      {value}
    </span>
  );
}
