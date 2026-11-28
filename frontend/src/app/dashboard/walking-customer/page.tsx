import type { Metadata } from "next";
import { DashboardShell } from "@/components/DashboardShell";
import { WalkingCustomerManager } from "@/components/WalkingCustomerManager";

export const metadata: Metadata = {
  title: "Walk-in Customer",
};

export default function WalkingCustomerPage() {
  return (
    <DashboardShell active="walking-customer">
      <WalkingCustomerManager />
    </DashboardShell>
  );
}
