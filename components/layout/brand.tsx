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

/** Resource Pitcher mark: your /public/favicon.svg, shown as-is (same file as the favicon and app icons). */
export function LogoMark({ className, title }: { className?: string; title?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src="/favicon.svg" alt={title ?? ""} aria-hidden={title ? undefined : true} width={32} height={32} className={cn("size-8 shrink-0", className)} />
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
