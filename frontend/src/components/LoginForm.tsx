"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { Eye, EyeOff, Lock } from "lucide-react";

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
      setError("Please enter your PIN code.");
      return;
    }

    setLoading(true);

    const result = await signIn("credentials", {
      pin: trimmed,
      redirect: false,
    });

    setLoading(false);

    if (result?.error) {
      setError("Invalid PIN code. Please try again.");
      return;
    }

    router.push(callbackUrl);
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      <label className="block text-sm">
        <span className="mb-1.5 block font-medium text-[var(--text-muted)]">PIN Code</span>
        <div className="relative">
          <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-dim)]" />
          <input
            type={showPin ? "text" : "password"}
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 12))}
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-soft)] py-3.5 pl-11 pr-12 text-center text-lg font-semibold tracking-[0.35em] text-[var(--text)] outline-none placeholder:tracking-normal placeholder:text-[var(--text-dim)] focus:border-[var(--gold)] focus:ring-2 focus:ring-[var(--gold)]/25"
            placeholder="•••••"
            aria-label="PIN code"
          />
          <button
            type="button"
            onClick={() => setShowPin((v) => !v)}
            className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[var(--text-dim)] transition hover:bg-white hover:text-[var(--navy)]"
            aria-label={showPin ? "Hide PIN" : "Show PIN"}
          >
            {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </label>

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-[var(--danger)]/25 bg-[var(--danger)]/8 px-3.5 py-2.5 text-sm text-[var(--danger)]"
        >
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={loading}
        className="btn-primary w-full py-3.5 text-sm uppercase tracking-[0.14em]"
      >
        {loading ? "Authenticating…" : "Login"}
      </button>
    </form>
  );
}
