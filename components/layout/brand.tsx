import { cn } from "@/lib/utils";

const HAS_LOGO = process.env.NEXT_PUBLIC_HAS_LOGO === "1";

/** TECH24 mark: uses /public/tech24-logo.svg if present at build time, otherwise a text wordmark. */
export function Tech24Mark({ className }: { className?: string }) {
  if (HAS_LOGO) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src="/tech24-logo.svg" alt="TECH24" className={cn("h-6 w-auto", className)} />;
  }
  return (
    <span className={cn("font-black tracking-tight", className)} aria-label="TECH24">
      TECH<span className="text-gradient">24</span>
    </span>
  );
}

export function ProductLogo({ className }: { className?: string }) {
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <span className="relative grid size-9 place-items-center rounded-xl bg-brand text-white shadow-lg shadow-brand-accent/20 ring-1 ring-white/10 dark:bg-brand-accent/10 dark:ring-brand-accent/30">
        <svg viewBox="0 0 24 24" className="size-5" fill="none" aria-hidden>
          <circle cx="11" cy="11" r="6.5" stroke="#00C2FF" strokeWidth="2" />
          <circle cx="11" cy="11" r="2" fill="#7C5CFF" />
          <path d="M16 16l4.5 4.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      </span>
      <span className="flex flex-col leading-tight">
        <span className="text-[15px] font-semibold tracking-tight">Agency Finder</span>
        <span className="text-[11px] text-muted-foreground">
          by <Tech24Mark className="text-[11px]" />
        </span>
      </span>
    </span>
  );
}
