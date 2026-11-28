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
  const restaurantName = session?.user.restaurantName || "Lexcore Solutions";

  const navbarControls = (
    <div className="flex items-center gap-2 sm:gap-2.5">
      <ThemeToggle />
      <div className="flex h-10 min-w-0 items-center gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--glass-bg)] px-2.5 shadow-[var(--shadow)] backdrop-blur-md">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[var(--navy-mid)] to-[var(--navy)] text-[11px] font-bold leading-none text-[var(--gold-champagne)] ring-2 ring-[var(--gold)]/25">
          {userName.slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0 leading-tight">
          <p className="truncate text-sm font-semibold text-[var(--text)]">{userName}</p>
          <p className="truncate text-[10px] font-medium uppercase tracking-[0.08em] text-[var(--text-dim)]">
            {roleLabel}
          </p>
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
          className="inline-flex h-10 items-center rounded-xl border border-[var(--border)] bg-[var(--glass-bg)] px-3.5 text-xs font-semibold text-[var(--text-muted)] shadow-sm backdrop-blur-md transition hover:border-[var(--gold)]/45 hover:text-[var(--gold-bright)]"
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
          <header className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
            <div className="flex min-w-0 items-center gap-2.5 lg:invisible lg:w-0 lg:overflow-hidden">
              <Image
                src="/logo.png"
                alt="Lexcore Solutions"
                width={32}
                height={32}
                className="h-8 w-8 shrink-0 rounded-xl border border-[var(--gold)]/40 bg-[var(--navy)] object-contain"
              />
              <span className="truncate font-display text-sm font-semibold tracking-wide text-[var(--text)]">
                {restaurantName}
              </span>
            </div>
            {navbarControls}
          </header>
          <DashboardMobileNav active={active} />
        </div>

        <main className="dashboard-main min-w-0 flex-1 p-4 sm:p-6 lg:p-7">{children}</main>
      </div>
    </div>
  );
}
