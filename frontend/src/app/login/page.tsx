import { Suspense } from "react";
import type { Metadata } from "next";
import { BrandLogo } from "@/components/BrandLogo";
import { LoginForm } from "@/components/LoginForm";
import { ThemeToggle } from "@/components/ThemeToggle";

export const metadata: Metadata = {
  title: "Staff Access",
};

export default function LoginPage() {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-[var(--bg)] px-4 py-12 text-[var(--text)]">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(212,175,55,0.2),transparent_55%)]" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_bottom,rgba(166,124,0,0.12),transparent_50%)]" />

      <div className="relative w-full max-w-md animate-fade-up">
        <div className="mb-8 flex flex-col items-center text-center">
          <BrandLogo size="hero" />
          <span className="font-display mt-4 text-3xl text-[var(--text)]">
            Cafe Foodizo
          </span>
          <span className="mt-1 text-xs uppercase tracking-[0.28em] text-[var(--text-dim)]">
            We Cook With Passion
          </span>
        </div>

        <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-6 shadow-[var(--shadow-md)] sm:p-8">
          <div className="mb-6 flex items-start justify-between gap-3">
            <div>
              <h1 className="font-display text-2xl text-[var(--text)]">Staff Access</h1>
              <p className="mt-1 text-sm text-[var(--text-muted)]">
                Enter your PIN to open the kitchen dashboard.
              </p>
            </div>
            <ThemeToggle className="shrink-0" />
          </div>

          <Suspense fallback={<p className="text-sm text-[var(--text-muted)]">Loading…</p>}>
            <LoginForm />
          </Suspense>
        </div>

        <p className="mt-6 text-center text-xs text-[var(--text-dim)]">
          © {new Date().getFullYear()} Cafe Foodizo
        </p>
      </div>
    </div>
  );
}
