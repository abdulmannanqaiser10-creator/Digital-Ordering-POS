import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { moveExpiredReservations } from "@/lib/reservation-archive";

export const runtime = "nodejs";

function isAuthorized(request: Request, secret: string): boolean {
  const authorization = request.headers.get("authorization");
  const supplied =
    authorization?.startsWith("Bearer ")
      ? authorization.slice("Bearer ".length)
      : request.headers.get("x-cron-secret");
  if (!supplied) return false;

  const expectedBuffer = Buffer.from(secret);
  const suppliedBuffer = Buffer.from(supplied);
  return (
    expectedBuffer.length === suppliedBuffer.length &&
    timingSafeEqual(expectedBuffer, suppliedBuffer)
  );
}

async function runArchive(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error("[cron/archive-reservations] CRON_SECRET is not configured.");
    return NextResponse.json({ error: "Cron authentication is not configured." }, { status: 503 });
  }
  if (!isAuthorized(request, secret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    // Idempotent: only rows with movedToOrdersAt = null and reservedAt <= now-12h are updated.
    const movedCount = await moveExpiredReservations();
    return NextResponse.json({ ok: true, movedCount });
  } catch (error) {
    console.error("[cron/archive-reservations]", error);
    return NextResponse.json({ error: "Could not move expired reservations." }, { status: 500 });
  }
}

export async function GET(request: Request) {
  return runArchive(request);
}

export async function POST(request: Request) {
  return runArchive(request);
}
