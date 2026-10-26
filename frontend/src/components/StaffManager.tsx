"use client";

import { useCallback, useEffect, useState } from "react";
import { format } from "date-fns";
import { ShieldCheck } from "lucide-react";
import { toast } from "@/components/ToastProvider";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/StateBlocks";
import { ApiError, apiJson } from "@/lib/api";

type StaffRow = {
  id: string;
  name: string;
  email: string;
  role: string;
  active: boolean;
  createdAt: string;
};

type StaffPayload = {
  staff?: StaffRow[];
  currentUserId?: string;
};

const emptyForm = { name: "", email: "", password: "", role: "STAFF" };

export function StaffManager({ isAdmin }: { isAdmin: boolean }) {
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [currentUserId, setCurrentUserId] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);
  const [rowBusy, setRowBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await apiJson<StaffPayload>("/api/dashboard/staff");
      setStaff(data.staff ?? []);
      setCurrentUserId(data.currentUserId ?? "");
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load staff.");
    } finally {
      setLoading(false);
      setRetrying(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function createStaff(e: React.FormEvent) {
    e.preventDefault();
    if (!isAdmin || busy) return;
    setBusy(true);
    try {
      await apiJson("/api/dashboard/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          email: form.email.trim(),
          password: form.password,
          role: form.role,
        }),
      });
      toast.success("Staff member added.");
      setForm(emptyForm);
      await load();
    } catch (e2) {
      toast.error(e2 instanceof ApiError ? e2.message : "Could not add the staff member.");
    } finally {
      setBusy(false);
    }
  }

  async function updateRole(id: string, role: string) {
    if (!isAdmin || rowBusy) return;
    setRowBusy(true);
    try {
      await apiJson("/api/dashboard/staff", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, role }),
      });
      toast.success("Role updated.");
      await load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not update the role.");
    } finally {
      setRowBusy(false);
    }
  }

  async function toggleActive(s: StaffRow) {
    if (!isAdmin || rowBusy) return;
    setRowBusy(true);
    try {
      await apiJson("/api/dashboard/staff", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: s.id, active: !s.active }),
      });
      toast.success("Account status updated.");
      await load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not update the account status.");
    } finally {
      setRowBusy(false);
    }
  }

  async function removeStaff(id: string) {
    if (!isAdmin || rowBusy || !confirm("Remove this staff member permanently?")) return;
    setRowBusy(true);
    try {
      await apiJson(`/api/dashboard/staff?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      toast.success("Staff member removed.");
      await load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not remove the staff member.");
    } finally {
      setRowBusy(false);
    }
  }

  if (loading) return <LoadingBlock label="Loading staff…" />;

  if (error && staff.length === 0) {
    return (
      <ErrorBlock
        message={error}
        onRetry={() => {
          setRetrying(true);
          load();
        }}
        retrying={retrying}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl text-[var(--text)] sm:text-3xl">Staff</h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          Team members who can sign in to the dashboard.{" "}
          {isAdmin ? (
            "Admins can add, promote, and remove staff."
          ) : (
            <span className="text-[var(--gold-dim)]">Only admins can manage staff.</span>
          )}
        </p>
      </div>

      {error && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--danger)]/30 bg-[var(--danger)]/[0.06] px-3 py-2 text-xs text-[var(--danger)]">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => {
              setRetrying(true);
              void load();
            }}
            disabled={retrying}
            className="shrink-0 rounded-lg border border-[var(--danger)]/40 px-2 py-1 font-semibold transition hover:bg-[var(--danger)]/10 disabled:opacity-50"
          >
            {retrying ? "Retrying…" : "Retry"}
          </button>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
        {isAdmin && (
          <section className="card p-5">
            <h2 className="font-display font-medium text-[var(--text)]">Add staff member</h2>
            <form onSubmit={createStaff} className="mt-4 space-y-3">
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Full name"
                className="input-theme w-full rounded-xl px-3 py-2 text-sm outline-none focus:border-[var(--gold)]"
              />
              <input
                required
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="Email"
                className="input-theme w-full rounded-xl px-3 py-2 text-sm outline-none focus:border-[var(--gold)]"
              />
              <input
                required
                type="password"
                minLength={6}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder="Temporary password"
                className="input-theme w-full rounded-xl px-3 py-2 text-sm outline-none focus:border-[var(--gold)]"
              />
              <select
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
                className="input-theme w-full rounded-xl px-3 py-2 text-sm outline-none focus:border-[var(--gold)]"
              >
                <option value="STAFF">Staff</option>
                <option value="ADMIN">Admin</option>
              </select>
              <button
                type="submit"
                disabled={busy || !form.name.trim() || !form.email.trim() || form.password.length < 6}
                className="btn-primary w-full"
              >
                {busy ? "Adding…" : "Add staff member"}
              </button>
            </form>
          </section>
        )}

        <section className="space-y-2">
          {staff.length === 0 ? (
            <EmptyBlock
              title="No staff members yet"
              hint={
                isAdmin
                  ? "Add your first team member with the form so they can sign in to the dashboard."
                  : "Only admins can add team members here."
              }
            />
          ) : (
            staff.map((s) => {
              const isSelf = s.id === currentUserId;
              return (
                <div
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] px-4 py-3 shadow-[var(--shadow)]"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--gold)]/15 text-sm font-bold text-[var(--gold-dim)]">
                      {s.name.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="font-medium text-[var(--text)]">
                        {s.name}
                        {isSelf && <span className="ml-2 text-xs text-[var(--text-dim)]">(you)</span>}
                      </p>
                      <p className="truncate text-xs text-[var(--text-dim)]">{s.email}</p>
                      <p className="text-[11px] text-[var(--text-dim)]">
                        Joined {format(new Date(s.createdAt), "dd MMM yyyy")}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <span
                      className={`flex items-center gap-1 rounded-full px-2.5 py-1 font-medium ring-1 ${
                        s.role === "ADMIN"
                          ? "bg-[var(--gold)]/10 text-[var(--gold-dim)] ring-[var(--gold)]/25"
                          : "bg-[var(--bg-soft)] text-[var(--text-muted)] ring-[var(--border)]"
                      }`}
                    >
                      {s.role === "ADMIN" && <ShieldCheck className="h-3.5 w-3.5" />}
                      {s.role === "ADMIN" ? "Admin" : "Staff"}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-1 font-medium ring-1 ${
                        s.active
                          ? "bg-[var(--success)]/10 text-[var(--success)] ring-[var(--success)]/25"
                          : "bg-[var(--danger)]/10 text-[var(--danger)] ring-[var(--danger)]/25"
                      }`}
                    >
                      {s.active ? "Active" : "Inactive"}
                    </span>
                    {isAdmin && (
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => updateRole(s.id, s.role === "ADMIN" ? "STAFF" : "ADMIN")}
                          disabled={isSelf || rowBusy}
                          className="rounded-lg border border-[var(--border)] bg-[var(--bg-card)] px-2.5 py-1.5 text-[var(--text-muted)] transition hover:border-[var(--gold)]/50 hover:text-[var(--gold-dim)] disabled:opacity-40"
                          title={isSelf ? "You cannot change your own role" : "Toggle role"}
                        >
                          {s.role === "ADMIN" ? "Make Staff" : "Make Admin"}
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleActive(s)}
                          disabled={isSelf || rowBusy}
                          className="rounded-lg border border-[var(--border)] bg-[var(--bg-card)] px-2.5 py-1.5 text-[var(--text-muted)] transition hover:border-[var(--gold)]/50 hover:text-[var(--gold-dim)] disabled:opacity-40"
                          title={isSelf ? "You cannot deactivate yourself" : "Toggle status"}
                        >
                          {s.active ? "Deactivate" : "Activate"}
                        </button>
                        <button
                          type="button"
                          onClick={() => removeStaff(s.id)}
                          disabled={isSelf || rowBusy}
                          className="rounded-lg border border-[var(--danger)]/30 bg-[var(--danger)]/[0.06] px-2.5 py-1.5 text-[var(--danger)] transition hover:bg-[var(--danger)]/[0.12] disabled:opacity-40"
                        >
                          Remove
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </section>
      </div>
    </div>
  );
}
