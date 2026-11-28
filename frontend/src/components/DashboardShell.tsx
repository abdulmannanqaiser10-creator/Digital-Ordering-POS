import { auth, signOut } from "@/lib/auth";
import Image from "next/image";
import { TableRequestsPanel } from "@/components/TableRequestsPanel";
import { OrderNotifications } from "@/components/OrderNotifications";
import {
  DashboardMobileNav,
  DashboardSidebar,
  type NavKey,
} from "@/components/DashboardSidebar";

export type { NavKey };

export async function DashboardShell({
  children,
  active,
}: {
  children: React.ReactNode;
  active: NavKey;
}) {
  const session = await auth();
  const userName = session?.user.name || "Admin";
  const roleLabel = session?.user.role === "ADMIN" ? "Administrator" : "Staff";
  const restaurantName = session?.user.restaurantName || "4AM";

  const navbarControls = (
    <div className="flex items-center gap-2 sm:gap-2.5">
      <div className="flex h-9 min-w-0 items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg-card)] px-2.5">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--gold)]/20 text-[11px] font-bold leading-none text-[var(--gold-bright)]">
          {userName.slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0 leading-tight">
          <p className="truncate text-sm font-medium text-[var(--text)]">{userName}</p>
          <p className="truncate text-[10px] text-[var(--text-dim)]">{roleLabel}</p>
        </div>
      </div>
      <OrderNotifications />
      <TableRequestsPanel className="shrink-0" />
      <form
        action={async () => {
          "use server";
          await signOut({ redirectTo: "/login" });
        }}
      >
        <button
          type="submit"
          className="inline-flex h-9 items-center rounded-lg border border-[var(--border)] px-3 text-xs text-[var(--text-muted)] transition hover:border-[var(--gold)]/40 hover:text-[var(--gold-bright)]"
        >
          Log out
        </button>
      </form>
    </div>
  );

  return (
    <div className="dashboard-shell min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <DashboardSidebar active={active} restaurantName={restaurantName} />

      <div className="dashboard-content flex min-w-0 flex-col">
        <div className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--bg-elevated)]/95 backdrop-blur supports-[backdrop-filter]:bg-[var(--bg-elevated)]/80">
          <header className="flex items-center justify-between gap-3 px-4 py-2.5">
            <div className="flex min-w-0 items-center gap-2 lg:invisible lg:w-0 lg:overflow-hidden">
              <Image
                src="/logo.png"
                alt="4AM"
                width={32}
                height={32}
                className="h-8 w-8 shrink-0 rounded-lg border border-[var(--gold)]/40 object-cover"
              />
              <span className="truncate font-display text-sm text-[var(--gold-bright)]">
                {restaurantName}
              </span>
            </div>
            {navbarControls}
          </header>
          <DashboardMobileNav active={active} />
        </div>

        <main className="dashboard-main min-w-0 flex-1 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
