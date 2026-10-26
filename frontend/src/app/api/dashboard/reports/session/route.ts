import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/session";
import { clearReportsUnlockCookie, reportsUnlockedFor } from "@/lib/reportsPin";
export const dynamic = "force-dynamic";

/** Reports unlock status. Exposes no report data — only whether this browser already unlocked them. */
export async function GET() {
  const session = await requireStaff();
  if (!session) {
    return NextResponse.json({ error: "Your session has expired. Sign in again." }, { status: 401 });
  }
  const unlocked = await reportsUnlockedFor(session.user.restaurantId);
  return NextResponse.json({ unlocked, isAdmin: session.user.role === "ADMIN" });
}

/** Lock Reports again for this browser (used by the Lock button). */
export async function DELETE() {
  const session = await requireStaff();
  if (!session) {
    return NextResponse.json({ error: "Your session has expired. Sign in again." }, { status: 401 });
  }
  await clearReportsUnlockCookie();
  return NextResponse.json({ ok: true });
}
