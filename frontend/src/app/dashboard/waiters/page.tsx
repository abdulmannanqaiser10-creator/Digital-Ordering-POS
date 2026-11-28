import type { Metadata } from "next";
import { DashboardShell } from "@/components/DashboardShell";
import { WaiterManager } from "@/components/WaiterManager";
import { auth } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Waiter Management",
};

export default async function WaitersPage() {
  const session = await auth();
  return (
    <DashboardShell active="waiters">
      <WaiterManager canManage={session?.user.role === "ADMIN"} />
    </DashboardShell>
  );
}
