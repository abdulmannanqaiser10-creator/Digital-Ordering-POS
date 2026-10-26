import type { Metadata } from "next";
import { DashboardShell } from "@/components/DashboardShell";
import { RewardsManager } from "@/components/RewardsManager";
import { auth } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Rewards & Loyalty",
};

export default async function RewardsPage() {
  const session = await auth();
  return (
    <DashboardShell active="rewards">
      <RewardsManager canManage={session?.user.role === "ADMIN"} />
    </DashboardShell>
  );
}
