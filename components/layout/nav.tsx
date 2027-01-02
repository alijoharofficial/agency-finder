"use client";
import { motion } from "framer-motion";
import { Ban, Briefcase, Building2, FileDown, Home, LayoutDashboard, LogOut, MoreHorizontal, Settings } from "lucide-react";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ProductLogo } from "./brand";
import { ThemeToggle } from "./theme-toggle";

export const NAV = [
  { href: "/", label: "Dashboard", short: "Home", icon: LayoutDashboard },
  { href: "/agencies", label: "Agency Finder", short: "Agencies", icon: Building2 },
  { href: "/jobs", label: "Job Finder", short: "Jobs", icon: Briefcase },
  { href: "/property-agents", label: "Property Agent Finder", short: "Agents", icon: Home },
  { href: "/exports", label: "Exports", short: "Exports", icon: FileDown },
  { href: "/do-not-contact", label: "Do Not Contact", short: "Do not contact", icon: Ban },
  { href: "/settings", label: "Settings", short: "Settings", icon: Settings },
] as const;

/** Phone tab bar: the four most used, the rest under "More". */
const TABS = NAV.slice(0, 4);
const MORE = NAV.slice(4);

export function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function useLogout() {
  const router = useRouter();
  return async () => {
    await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
    toast.success("Signed out");
    router.replace("/login");
    router.refresh();
  };
}

/** Desktop: fixed sidebar. */
export function Sidebar() {
  const pathname = usePathname();
  const logout = useLogout();
  return (
    <aside className="fixed inset-y-0 left-0 z-[1000] hidden w-64 flex-col border-r bg-background/80 backdrop-blur-xl md:flex">
      <Link href="/" className="m-4 rounded-xl p-2" aria-label="Finder.io — dashboard">
        <ProductLogo />
      </Link>
      <nav aria-label="Main" className="flex flex-1 flex-col gap-1 px-3">
        {NAV.map(({ href, label, icon: Icon }) => {
          const active = isActive(pathname, href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
                active ? "text-foreground" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
              )}
            >
              {active && (
                <motion.span layoutId="nav-pill" className="absolute inset-0 rounded-xl bg-muted" transition={{ type: "spring", stiffness: 400, damping: 32 }} />
              )}
              {active && <motion.span layoutId="nav-bar" className="absolute inset-y-2 left-0 w-1 rounded-full bg-brand-accent" />}
              <Icon className="relative size-4" aria-hidden />
              <span className="relative">{label}</span>
            </Link>
          );
        })}
      </nav>
      <div className="flex items-center justify-between border-t p-3">
        <ThemeToggle />
        <Button variant="ghost" size="sm" onClick={logout} className="text-muted-foreground">
          <LogOut /> Sign out
        </Button>
      </div>
    </aside>
  );
}

/** Mobile: slim top bar (logo, theme, sign out) + bottom tabs. */
export function MobileHeader() {
  const logout = useLogout();
  return (
    <header className="sticky top-0 z-[1000] flex h-14 items-center gap-2 border-b bg-background/80 px-4 backdrop-blur-xl md:hidden">
      <Link href="/" className="rounded-xl" aria-label="Finder.io — dashboard">
        <ProductLogo />
      </Link>
      <div className="ml-auto flex items-center">
        <ThemeToggle />
        <Button variant="ghost" size="icon" onClick={logout} aria-label="Sign out" className="rounded-full">
          <LogOut className="size-5" />
        </Button>
      </div>
    </header>
  );
}

export function BottomTabs() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const moreActive = MORE.some((m) => isActive(pathname, m.href));
  useEffect(() => {
    const t = setTimeout(() => setOpen(false));
    return () => clearTimeout(t);
  }, [pathname]);
  const tab = (active: boolean) => cn("relative flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium", active ? "text-foreground" : "text-muted-foreground");
  return (
    <>
      {open && <button type="button" aria-label="Close menu" className="fixed inset-0 z-[999] bg-background/40 backdrop-blur-[1px] md:hidden" onClick={() => setOpen(false)} />}
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-[1000] border-t bg-background/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden">
        {open && (
          <ul id="more-menu" className="grid gap-1 border-b p-2">
            {MORE.map(({ href, label, icon: Icon }) => {
              const active = isActive(pathname, href);
              return (
                <li key={href}>
                  <Link href={href} aria-current={active ? "page" : undefined} className={cn("flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium", active ? "bg-muted text-foreground" : "text-muted-foreground")}>
                    <Icon className="size-5" aria-hidden /> {label}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        <div className="grid grid-cols-5">
          {TABS.map(({ href, short, icon: Icon }) => {
            const active = isActive(pathname, href);
            return (
              <Link key={href} href={href} aria-current={active ? "page" : undefined} className={tab(active)}>
                {active && <motion.span layoutId="tab-dot" className="absolute top-0 h-0.5 w-8 rounded-full bg-brand-accent" />}
                <Icon className={cn("size-5", active && "text-link dark:text-brand-accent")} aria-hidden />
                {short}
              </Link>
            );
          })}
          <button type="button" className={tab(moreActive || open)} aria-expanded={open} aria-controls="more-menu" onClick={() => setOpen((v) => !v)}>
            {moreActive && <motion.span layoutId="tab-dot" className="absolute top-0 h-0.5 w-8 rounded-full bg-brand-accent" />}
            <MoreHorizontal className={cn("size-5", moreActive && "text-link dark:text-brand-accent")} aria-hidden />
            More
          </button>
        </div>
      </nav>
    </>
  );
}
