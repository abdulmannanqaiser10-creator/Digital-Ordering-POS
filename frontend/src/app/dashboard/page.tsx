import type { Metadata } from "next";
import { DashboardShell } from "@/components/DashboardShell";
import {
  DashboardPerformanceSection,
} from "@/components/DashboardOverview";
import { OrdersBoard } from "@/components/OrdersBoard";
import { RecentOrdersSection } from "@/components/RecentOrdersSection";

export const metadata: Metadata = {
  title: "Dashboard | Cafe Foodizo",
};

export default function DashboardPage() {
  return (
    <DashboardShell active="orders">
      <div className="space-y-8">
        <section>
          <div className="mb-4">
            <h1 className="font-display text-2xl text-[var(--text)] sm:text-3xl">Live Orders</h1>
            <p className="mt-0.5 text-sm text-[var(--text-muted)]">
              Kitchen board — accept and manage incoming tickets.
            </p>
          </div>
          <OrdersBoard />
        </section>
        <RecentOrdersSection />
        <DashboardPerformanceSection />
      </div>
    </DashboardShell>
  );
}
