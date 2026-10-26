import type { Metadata } from "next";
import { DashboardShell } from "@/components/DashboardShell";
import { ProfileManager } from "@/components/ProfileManager";
import { PrinterSettingsPanel } from "@/components/PrinterSettingsPanel";

export const metadata: Metadata = {
  title: "Settings",
};

export default function ProfilePage() {
  return (
    <DashboardShell active="profile">
      <div className="space-y-6">
        <ProfileManager />
        <PrinterSettingsPanel />
      </div>
    </DashboardShell>
  );
}
