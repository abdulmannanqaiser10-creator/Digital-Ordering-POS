import { redirect } from "next/navigation";

/** Rewards & Loyalty removed from navigation — redirect legacy bookmarks. */
export default function RewardsPage() {
  redirect("/dashboard");
}
