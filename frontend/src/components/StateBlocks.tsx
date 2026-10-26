"use client";

import { AlertTriangle, Inbox, RotateCw } from "lucide-react";

export function LoadingBlock({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="space-y-4" role="status" aria-live="polite">
      <div className="flex items-center gap-2 text-sm text-[var(--text-muted)]">
        <RotateCw className="h-4 w-4 animate-spin text-[var(--gold)]" />
        {label}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-20 animate-pulse rounded-2xl border border-[var(--border)] bg-[var(--bg-soft)]" />
        ))}
      </div>
      <div className="h-40 animate-pulse rounded-2xl border border-[var(--border)] bg-[var(--bg-soft)]" />
    </div>
  );
}

export function ErrorBlock({
  message,
  onRetry,
  retrying = false,
}: {
  message: string;
  onRetry?: () => void;
  retrying?: boolean;
}) {
  return (
    <div className="rounded-2xl border border-[var(--danger)]/30 bg-[var(--danger)]/[0.06] px-4 py-6 text-center">
      <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-[var(--danger)]/15">
        <AlertTriangle className="h-5 w-5 text-[var(--danger)]" />
      </div>
      <p className="mt-3 text-sm font-semibold text-[var(--text)]">Could not load this data</p>
      <p className="mx-auto mt-1 max-w-md text-sm text-[var(--text-muted)]">{message}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} disabled={retrying} className="btn-secondary mt-4">
          <RotateCw className={`h-4 w-4 ${retrying ? "animate-spin" : ""}`} />
          {retrying ? "Retrying…" : "Try again"}
        </button>
      )}
    </div>
  );
}

export function EmptyBlock({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-12 text-center">
      <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg-soft)] text-[var(--gold)]">
        <Inbox className="h-5 w-5" />
      </div>
      <p className="mt-3 text-sm font-semibold text-[var(--text)]">{title}</p>
      {hint && <p className="mx-auto mt-1 max-w-md text-sm text-[var(--text-muted)]">{hint}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}
