import type { Metadata } from "next";
import { DashboardShell } from "@/components/DashboardShell";
import { ReservationsManager } from "@/components/ReservationsManager";

export const metadata: Metadata = {
  title: "Reservations | Cafe Foodizo",
};

export default function ReservationsPage() {
  return (
    <DashboardShell active="reservations">
      <ReservationsManager />
    </DashboardShell>
  );
}
