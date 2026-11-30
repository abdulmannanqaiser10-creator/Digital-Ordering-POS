import { auth, signOut } from "@/lib/auth";
import Image from "next/image";
import { TableRequestsPanel } from "@/components/TableRequestsPanel";
import { OrderNotifications } from "@/components/OrderNotifications";
import { ThemeToggle } from "@/components/ThemeToggle";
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
  const restaurantName = session?.user.restaurantName || "Cafe Foodizo";

  const navbarControls = (
    <div className="flex items-center gap-2 sm:gap-2.5">
      <ThemeToggle className="h-9 w-9 shrink-0" />
      <OrderNotifications />
      <TableRequestsPanel className="shrink-0" />
      <div className="flex h-9 min-w-0 items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--glass-bg)] px-2.5 shadow-[var(--shadow)] backdrop-blur-md">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--gold)]/35 bg-[var(--gold-soft)] text-[11px] font-bold leading-none text-[var(--gold-dim)]">
          {userName.slice(0, 1).toUpperCase()}
        </span>
        <div className="hidden min-w-0 leading-tight sm:block">
          <p className="truncate text-sm font-semibold text-[var(--text)]">{userName}</p>
          <p className="truncate text-[10px] font-medium uppercase tracking-[0.08em] text-[var(--text-dim)]">
            {roleLabel}
          </p>
        </div>
      </div>
      <form
        action={async () => {
          "use server";
          await signOut({ redirectTo: "/login" });
        }}
      >
        <button
          type="submit"
          className="inline-flex h-9 min-h-9 items-center rounded-[10px] border border-[var(--border)] bg-[var(--glass-bg)] px-3 text-xs font-medium text-[var(--text-muted)] backdrop-blur-md transition hover:border-[var(--gold)]/50 hover:text-[var(--gold-dim)]"
        >
          Log out
        </button>
      </form>
    </div>
  );

  return (
    <div className="dashboard-shell min-h-screen text-[var(--text)]">
      <DashboardSidebar active={active} restaurantName={restaurantName} />

      <div className="dashboard-content flex min-w-0 flex-col">
        <div className="dashboard-header sticky top-0 z-40">
          <header className="flex items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
            <div className="flex min-w-0 items-center gap-2 lg:invisible lg:w-0 lg:overflow-hidden">
              <div className="relative h-8 w-8 shrink-0 overflow-hidden rounded-lg border border-[var(--gold)]/40 bg-[var(--bg-card)]">
                <Image
                  src="/logo.png"
                  alt="Cafe Foodizo"
                  width={32}
                  height={32}
                  className="h-full w-full object-contain p-0.5"
                />
              </div>
              <span className="truncate font-display text-sm text-[var(--gold-dim)]">
                {restaurantName}
              </span>
            </div>
            {navbarControls}
          </header>
          <DashboardMobileNav active={active} />
        </div>

        <main className="dashboard-main mx-auto min-w-0 w-full flex-1 p-4 sm:p-6 lg:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
