import { NextResponse } from "next/server";
import { connection } from "next/server";
import { listRewardCatalog, RewardHttpError } from "@/lib/rewards-server";

export const dynamic = "force-dynamic";

function catalogError(error: unknown) {
  if (error instanceof RewardHttpError) {
    return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
  }
  console.error("Rewards catalog error:", error);
  return NextResponse.json({ error: "Could not load rewards." }, { status: 500 });
}

export async function GET(request: Request) {
  await connection();
  const url = new URL(request.url);
  const slug = url.searchParams.get("slug")?.trim() || "";
  if (!slug) {
    return NextResponse.json({ error: "Restaurant is required." }, { status: 400 });
  }
  try {
    return NextResponse.json(await listRewardCatalog(slug));
  } catch (error) {
    return catalogError(error);
  }
}
