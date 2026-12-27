import { AppFooter } from "@/components/layout/app-footer";
import { BottomTabs, MobileHeader, Sidebar } from "@/components/layout/nav";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative min-h-screen">
      <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 bg-dots [mask-image:radial-gradient(ellipse_at_top,black_30%,transparent_75%)]" />
      <div aria-hidden className="pointer-events-none fixed -top-40 left-1/2 -z-10 h-80 w-[60rem] -translate-x-1/2 rounded-full bg-gradient-to-r from-brand-accent/10 via-brand-accent-2/10 to-transparent blur-3xl" />
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[2000] focus:rounded-lg focus:bg-card focus:px-4 focus:py-2">
        Skip to content
      </a>
      <Sidebar />
      <div className="flex min-h-screen flex-col pb-20 md:pb-0 md:pl-64">
        <MobileHeader />
        <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 md:py-8">
          {children}
        </main>
        <AppFooter />
      </div>
      <BottomTabs />
    </div>
  );
}
