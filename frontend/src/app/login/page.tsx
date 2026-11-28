import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { BrandLogo } from "@/components/BrandLogo";
import { LoginForm } from "@/components/LoginForm";

export const metadata: Metadata = {
  title: "Staff Login",
};

export default function LoginPage() {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4 py-12 text-[var(--text)]">
      <div className="pointer-events-none absolute inset-0 navy-gradient" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_15%_15%,rgba(212,175,87,0.2),transparent_48%),radial-gradient(ellipse_at_85%_80%,rgba(115,88,212,0.16),transparent_42%),radial-gradient(ellipse_at_50%_100%,rgba(31,175,198,0.1),transparent_40%)]" />

      <div className="relative w-full max-w-md animate-fade-up">
        <Link href="/" className="mb-8 flex flex-col items-center text-center">
          <BrandLogo size="hero" showWordmark onDark />
        </Link>

        <div className="rounded-[1.4rem] border border-white/15 bg-white/95 p-6 shadow-[var(--shadow-lift)] backdrop-blur-md sm:p-8">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--gold-bright)]">
            Staff access
          </p>
          <h1 className="font-display mt-2 text-2xl text-[var(--navy)] sm:text-[1.75rem]">
            Welcome back
          </h1>
          <p className="mt-1.5 text-sm text-[var(--text-muted)]">
            Enter your PIN to access the Lexcore Solutions POS dashboard.
          </p>

          <div className="mt-6">
            <Suspense
              fallback={<p className="text-sm text-[var(--text-muted)]">Loading…</p>}
            >
              <LoginForm />
            </Suspense>
          </div>
        </div>

        <p className="mt-6 text-center text-xs text-white/55">
          © {new Date().getFullYear()} Lexcore Solutions
        </p>
      </div>
    </div>
  );
}
