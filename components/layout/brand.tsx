import { cn } from "@/lib/utils";

const HAS_LOGO = process.env.NEXT_PUBLIC_HAS_LOGO === "1";

export const PRODUCT_NAME = "Resource Pitcher";
export const PRODUCT_TAGLINE = "Find the teams that need you, and pitch yourself.";

/** TECH24 mark: uses /public/tech24-logo.svg if present at build time, otherwise a text wordmark. */
export function Tech24Mark({ className }: { className?: string }) {
  if (HAS_LOGO) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src="/tech24-logo.svg" alt="TECH24" className={cn("h-6 w-auto", className)} />;
  }
  return (
    <span className={cn("font-black tracking-tight", className)} aria-label="TECH24">
      TECH<span className="text-brand-accent">24</span>
    </span>
  );
}

/**
 * Resource Pitcher mark: a paper plane (the pitch) leaving a crosshair (the find).
 * The crosshair uses currentColor, so it follows the text colour in light and dark mode;
 * the plane uses the TECH24 accent in two flat tones (no gradients, sharp at 16px).
 * Same geometry as /public/logo.svg and the app icons.
 */
export function LogoMark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className={cn("size-8 shrink-0", className)} role={title ? "img" : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <g stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
        <circle cx="11" cy="21" r="6.4" />
        <path d="M11 11.6v2.2M1.6 21h2.2M11 28.2v2.2" />
      </g>
      <circle cx="11" cy="21" r="2" fill="currentColor" />
      <path d="M30.4 1.6 12.6 9.2l5.6 3.9z" className="fill-brand-accent" />
      <path d="M30.4 1.6 18.2 13.1l3.9 6.1z" className="fill-brand-accent-strong dark:fill-[#8fe3ff]" />
    </svg>
  );
}

export function ProductLogo({ className, size = "md" }: { className?: string; size?: "md" | "lg" }) {
  return (
    <span className={cn("flex items-center gap-2.5 text-foreground", className)}>
      <LogoMark className={size === "lg" ? "size-11" : "size-8"} />
      <span className="flex flex-col leading-tight">
        <span className={cn("font-semibold tracking-tight", size === "lg" ? "text-xl" : "text-[15px]")}>{PRODUCT_NAME}</span>
        <span className="text-[11px] text-muted-foreground">
          by <Tech24Mark className="text-[11px] text-foreground" />
        </span>
      </span>
    </span>
  );
}
