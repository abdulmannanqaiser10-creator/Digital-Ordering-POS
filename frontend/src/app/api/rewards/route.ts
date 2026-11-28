import { NextResponse } from "next/server";
import { z } from "zod";
import { RewardHttpError, readRewardAccount, saveRewardAccountOnServer } from "@/lib/rewards-server";

const saveSchema = z.object({
  restaurantSlug: z.string().min(1),
  phone: z.string().trim().min(1).max(30),
  countryCode: z.string().trim().min(2).max(6).optional().nullable(),
  name: z.string().trim().max(100).optional().nullable(),
  orderIds: z.array(z.string().min(1)).max(20).optional(),
  tableNumber: z.number().int().positive().nullable().optional(),
});

function rewardError(error: unknown) {
  if (error instanceof RewardHttpError) {
    return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
  }
  console.error("Rewards error:", error);
  return NextResponse.json({ error: "Could not save rewards." }, { status: 500 });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const slug = url.searchParams.get("slug")?.trim() || "";
  const phone = url.searchParams.get("phone")?.trim() || "";
  if (!slug || !phone) {
    return NextResponse.json({ error: "Restaurant and contact number are required." }, { status: 400 });
  }
  try {
    return NextResponse.json(await readRewardAccount(slug, phone));
  } catch (error) {
    return rewardError(error);
  }
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const parsed = saveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Check the contact number and try again." }, { status: 400 });
  }
  try {
    const saved = await saveRewardAccountOnServer(parsed.data);
    return NextResponse.json(saved);
  } catch (error) {
    return rewardError(error);
  }
}
