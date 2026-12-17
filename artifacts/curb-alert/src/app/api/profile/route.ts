import { NextResponse } from "next/server";
import { db } from "@/db";
import { players } from "@/db/schema";
import { and, eq, isNull } from "drizzle-orm";
import { getPlayerByToken } from "@/lib/server/players";
import { sanitizeLook } from "@/lib/game/look";
import { hashPassword, newToken, validatePassword, verifyPassword } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    token?: string;
    look?: unknown;
    password?: string;
    currentPassword?: string;
    logoutEverywhere?: boolean;
  };
  const found = await getPlayerByToken(body.token, true);
  if (!found) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const p = found.player;
  if (!p.passwordHash && body.password === undefined) {
    return NextResponse.json({ error: "Set an account password before playing." }, { status: 403 });
  }

  if (body.look !== undefined) {
    const look = sanitizeLook(body.look);
    await db.update(players).set({ look }).where(eq(players.id, p.id));
    return NextResponse.json({ ok: true, look });
  }

  if (body.password !== undefined) {
    const err = validatePassword(body.password);
    if (err) return NextResponse.json({ error: err }, { status: 400 });
    if (p.passwordHash && !(await verifyPassword(String(body.currentPassword ?? ""), p.passwordHash))) {
      return NextResponse.json({ error: "Current password is wrong" }, { status: 401 });
    }
    const updated = await db.update(players).set({ passwordHash: await hashPassword(body.password) })
      .where(and(eq(players.id, p.id), p.passwordHash ? eq(players.passwordHash, p.passwordHash) : isNull(players.passwordHash))).returning({ id: players.id });
    if (!updated.length) return NextResponse.json({ error: "The account password changed. Sign in again." }, { status: 409 });
    return NextResponse.json({ ok: true });
  }

  if (body.logoutEverywhere) {
    const token = newToken();
    await db.update(players).set({ token }).where(eq(players.id, p.id));
    return NextResponse.json({ ok: true, token });
  }

  return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
}
