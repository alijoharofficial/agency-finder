"use client";
import { motion } from "framer-motion";
import { ArrowRight, Eye, EyeOff, Loader2, LockKeyhole } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { PRODUCT_TAGLINE, ProductLogo, Tech24Mark } from "@/components/layout/brand";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/client";

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await apiFetch("/api/auth/login", { method: "POST", body: JSON.stringify({ password }) });
      toast.success("Welcome back");
      const next = params.get("next");
      router.replace(next && next.startsWith("/") && !next.startsWith("//") ? next : "/");
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative grid min-h-screen place-items-center overflow-hidden px-4">
      {/* Animated background */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-dots" />
      <div aria-hidden className="pointer-events-none absolute -left-32 top-[-10%] -z-10 size-[34rem] animate-float rounded-full bg-brand-accent/25 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -right-24 bottom-[-15%] -z-10 size-[30rem] animate-float rounded-full bg-brand-accent-2/25 blur-3xl [animation-delay:-7s]" />
      <div className="absolute right-4 top-4">
        <ThemeToggle />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: "spring", stiffness: 200, damping: 22 }}
        className="w-full max-w-sm"
      >
        <div className="rounded-3xl border bg-card/80 p-8 shadow-2xl shadow-brand/10 backdrop-blur-xl">
          <div className="mb-8 flex flex-col items-center gap-4 text-center">
            <ProductLogo size="lg" />
            <p className="text-sm text-muted-foreground">{PRODUCT_TAGLINE}</p>
            <div>
              <h1 className="text-xl font-semibold tracking-tight">Sign in</h1>
              <p className="mt-1 text-sm text-muted-foreground">Enter the portal password to continue.</p>
            </div>
          </div>
          <form onSubmit={onSubmit} className="space-y-4" noValidate>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <div className="relative">
                <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input
                  id="password"
                  type={show ? "text" : "password"}
                  autoComplete="current-password"
                  autoFocus
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? "pw-error" : undefined}
                  className="h-11 pl-9 pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShow((s) => !s)}
                  className="absolute right-2 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:text-foreground"
                  aria-label={show ? "Hide password" : "Show password"}
                >
                  {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
              {error && (
                <p id="pw-error" role="alert" className="text-sm text-danger">
                  {error}
                </p>
              )}
            </div>
            <Button type="submit" variant="accent" size="lg" className="w-full" disabled={loading || !password}>
              {loading ? <Loader2 className="animate-spin" /> : <ArrowRight />}
              {loading ? "Signing in…" : "Sign in"}
            </Button>
          </form>
        </div>
        <p className="mt-6 text-center text-xs text-muted-foreground">
          <Tech24Mark /> · <span className="text-gradient font-medium">Connecting to the world</span>
        </p>
      </motion.div>
    </div>
  );
}
