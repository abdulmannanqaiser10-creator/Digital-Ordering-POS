"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const callbackUrl = searchParams.get("callbackUrl") || "/dashboard";

  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmed = pin.trim();
    if (!trimmed) {
      setError("Enter your staff PIN to continue.");
      return;
    }

    setLoading(true);

    const result = await signIn("credentials", {
      pin: trimmed,
      redirect: false,
    });

    setLoading(false);

    if (result?.error) {
      setError("Invalid PIN. Please try again.");
      return;
    }

    router.push(callbackUrl);
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      <label className="block text-sm">
        <span className="mb-1.5 block font-medium text-[var(--text-muted)]">Staff PIN</span>
        <div className="relative">
          <input
            type={showPin ? "text" : "password"}
            inputMode="numeric"
            autoComplete="current-password"
            required
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-soft)] px-4 py-3.5 pr-12 text-sm tracking-[0.2em] text-[var(--text)] outline-none placeholder:tracking-normal placeholder:text-[var(--text-dim)] focus:border-[var(--gold)] focus:ring-1 focus:ring-[var(--gold)]/40"
            placeholder="Enter PIN"
            disabled={loading}
          />
          <button
            type="button"
            onClick={() => setShowPin((v) => !v)}
            aria-label={showPin ? "Hide PIN" : "Show PIN"}
            className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-[var(--text-dim)] transition hover:text-[var(--gold-bright)]"
          >
            {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </label>

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger)]/10 px-3 py-2.5 text-sm text-[var(--danger)]"
        >
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={loading}
        className="w-full rounded-xl bg-[var(--gold)] py-3.5 text-sm font-bold uppercase tracking-wider text-[var(--on-gold)] transition hover:brightness-105 disabled:opacity-60"
      >
        {loading ? "Authenticating…" : "Login"}
      </button>
    </form>
  );
}
