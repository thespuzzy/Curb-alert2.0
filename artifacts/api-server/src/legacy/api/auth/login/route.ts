import { NextResponse } from "next/server";
import { db } from "@/db";
import { players } from "@/db/schema";
import { sql } from "drizzle-orm";
import { getPlayerByToken } from "@/lib/server/players";
import { cleanName, clearFails, rateLimited, recordFail, sessionResponse, verifyPassword } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { name?: string; password?: string };
  const name = cleanName(body.name);
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const key = `${name.toLowerCase()}|${ip}`;
  if (rateLimited(key)) return NextResponse.json({ error: "Too many attempts. Try again in a few minutes." }, { status: 429 });

  const rows = await db.select().from(players).where(sql`lower(${players.name}) = lower(${name})`).limit(1);
  const p = rows[0];
  if (!p) {
    recordFail(key);
    return NextResponse.json({ error: "Wrong street name or password" }, { status: 401 });
  }
  if (!p.passwordHash) {
    return NextResponse.json(
      { error: "This account doesn't have a password yet. Open the game on the device you made it on and set one under ❓ → Account." },
      { status: 401 },
    );
  }
  if (!(await verifyPassword(String(body.password ?? ""), p.passwordHash))) {
    recordFail(key);
    return NextResponse.json({ error: "Wrong street name or password" }, { status: 401 });
  }
  clearFails(key);
  const found = await getPlayerByToken(p.token);
  if (!found) return NextResponse.json({ error: "Login failed" }, { status: 500 });
  return sessionResponse(found.player, found.wiped);
}
