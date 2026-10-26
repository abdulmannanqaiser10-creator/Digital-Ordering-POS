import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/session";
import {
  clearPinFailures,
  pinAttemptAllowed,
  recordPinFailure,
  setReportsUnlockCookie,
  verifyReportsPinValue,
} from "@/lib/reportsPin";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const session = await requireStaff();
  if (!session) {
    return NextResponse.json({ error: "Your session has expired. Sign in again." }, { status: 401 });
  }

  const allowed = pinAttemptAllowed(session.user.restaurantId);
  if (!allowed.ok) {
    return NextResponse.json(
      { error: `Too many incorrect PIN attempts. Try again in ${Math.ceil(allowed.retryAfterSec / 60)} minutes.` },
      { status: 429 }
    );
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Enter your Reports PIN." }, { status: 400 });
  }
  const pin = typeof (body as { pin?: unknown }).pin === "string" ? String((body as { pin: string }).pin).trim() : "";
  if (!pin) {
    return NextResponse.json({ error: "PIN required" }, { status: 400 });
  }

  let restaurant: { reportsPinHash: string | null } | null = null;
  try {
    restaurant = await prisma.restaurant.findUnique({
      where: { id: session.user.restaurantId },
      select: { reportsPinHash: true },
    });
  } catch (e) {
    console.error("reports/verify-pin: database lookup failed", e);
    return NextResponse.json(
      { error: "The server could not read your Reports PIN settings. Please try again in a moment." },
      { status: 503 }
    );
  }

  if (!restaurant) {
    return NextResponse.json({ error: "This account is not linked to a restaurant profile." }, { status: 404 });
  }
  if (!restaurant.reportsPinHash && !(process.env.REPORTS_PIN || "").trim()) {
    return NextResponse.json(
      {
        error:
          "No Reports PIN is configured yet. An admin must set one in Reports → PIN Settings, or the server needs a REPORTS_PIN value.",
      },
      { status: 409 }
    );
  }

  const ok = await verifyReportsPinValue(pin, restaurant.reportsPinHash);
  if (!ok) {
    recordPinFailure(session.user.restaurantId);
    return NextResponse.json({ error: "Incorrect PIN" }, { status: 401 });
  }

  clearPinFailures(session.user.restaurantId);
  try {
    await setReportsUnlockCookie(session.user.restaurantId);
  } catch (e) {
    console.error("reports/verify-pin: could not set the unlock cookie", e);
    return NextResponse.json(
      { error: "The PIN was correct, but the server could not remember this session. Check the server's AUTH_SECRET configuration." },
      { status: 503 }
    );
  }
  return NextResponse.json({ ok: true });
}
