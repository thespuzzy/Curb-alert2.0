import { NextResponse } from "next/server";
import { getPlayerByToken } from "@/lib/server/players";
import { sessionResponse } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

/** Resume a saved session from a device token. New accounts use /api/auth/register. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { token?: string };
  const found = await getPlayerByToken(body.token, true);
  if (!found) return NextResponse.json({ error: "Session expired. Please log in." }, { status: 401 });
  return sessionResponse(found.player, found.wiped);
}
