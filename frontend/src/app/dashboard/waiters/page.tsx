import { redirect } from "next/navigation";

/** Waiter Management removed from navigation — redirect legacy bookmarks. */
export default function WaitersPage() {
  redirect("/dashboard");
}
