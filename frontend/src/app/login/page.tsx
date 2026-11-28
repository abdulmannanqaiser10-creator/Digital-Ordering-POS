import { Suspense } from "react";
import type { Metadata } from "next";
import { BrandLogo } from "@/components/BrandLogo";
import { LoginForm } from "@/components/LoginForm";

export const metadata: Metadata = {
  title: "Staff Access",
};

export default function LoginPage() {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-[var(--bg)] px-4 py-12 text-[var(--text)]">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(198,160,74,0.16),transparent_55%)]" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_bottom,rgba(5,5,5,0.95),transparent_55%)]" />

      <div className="relative w-full max-w-md">
        <div className="mb-8 flex flex-col items-center text-center">
          <BrandLogo size="hero" />
          <span className="font-display mt-4 text-3xl text-[var(--gold-bright)]">
            Cafe Foodizo
          </span>
          <span className="mt-1 text-xs uppercase tracking-[0.28em] text-[var(--text-dim)]">
            We Cook With Passion
          </span>
        </div>

        <div className="rounded-2xl border border-[var(--border)] bg-[var(--glass-strong)] p-6 shadow-[var(--shadow-md)] backdrop-blur-xl sm:p-8">
          <h1 className="font-display text-2xl text-[var(--text)]">Staff Access</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Enter your PIN to open the kitchen dashboard.
          </p>

            <div className="mt-6">
              <Suspense
                fallback={<p className="text-sm text-[var(--text-muted)]">Loading…</p>}
              >
                <LoginForm />
              </Suspense>
            </div>
          </div>
        </div>

        <p className="mt-6 text-center text-xs text-white/55">
          © {new Date().getFullYear()} Lexcore Solutions
        </p>
      </div>
    </div>
  );
}
