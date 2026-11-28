import type { NextRequest } from "next/server";
import { handlers } from "@/lib/auth";

// Next's dev route matcher reads static exports, so the methods are re-exported
// as named functions instead of a destructured `export const { GET, POST }`.
export async function GET(request: NextRequest) {
  return handlers.GET(request);
}

export async function POST(request: NextRequest) {
  return handlers.POST(request);
}
