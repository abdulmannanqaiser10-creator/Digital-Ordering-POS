import type { Metadata } from "next";
import { DashboardShell } from "@/components/DashboardShell";
import { DashboardAnalytics } from "@/components/DashboardAnalytics";
import { OrdersBoard } from "@/components/OrdersBoard";

export const metadata: Metadata = {
  title: "Dashboard",
};

export default function DashboardPage() {
  return (
    <DashboardShell active="orders">
      <div className="space-y-6">
        <DashboardAnalytics />
        <OrdersBoard />
      </div>
    </DashboardShell>
  );
}
