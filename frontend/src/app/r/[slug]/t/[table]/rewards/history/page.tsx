import { Suspense } from "react";
import { notFound } from "next/navigation";
import { RewardsApp } from "@/components/rewards/RewardsApp";

type Props = { params: Promise<{ slug: string; table: string }> };

export default async function RewardsHistoryPage({ params }: Props) {
  const { slug, table } = await params;
  const tableNumber = Number(table);
  if (!Number.isInteger(tableNumber) || tableNumber < 1) notFound();
  return (
    <Suspense fallback={<div className="menu-theme min-h-screen" />}>
      <RewardsApp slug={slug} tableNumber={tableNumber} view="history" />
    </Suspense>
  );
}