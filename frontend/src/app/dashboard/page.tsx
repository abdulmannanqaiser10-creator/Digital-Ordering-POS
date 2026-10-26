import type { Metadata } from "next";
import { DashboardShell } from "@/components/DashboardShell";
import { OrdersBoard } from "@/components/OrdersBoard";

export const metadata: Metadata = {
  title: "Orders | 4AM Dashboard",
};

export default function DashboardPage() {
  return (
    <DashboardShell active="orders">
      <OrdersBoard />
    </DashboardShell>
  );
}
