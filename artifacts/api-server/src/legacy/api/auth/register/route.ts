import { NextResponse } from "next/server";
import { db } from "@/db";
import { players } from "@/db/schema";
import { sql } from "drizzle-orm";
import { currentSeason } from "@/lib/season";
import { defaultState } from "@/lib/game/types";
import { getWorld } from "@/lib/game/world";
import { sanitizeLook } from "@/lib/game/look";
import { cleanName, hashPassword, newToken, sessionResponse, validatePassword } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { name?: string; password?: string; look?: unknown };
  const name = cleanName(body.name);
  if (name.length < 3) return NextResponse.json({ error: "Street name must be 3–16 letters or numbers" }, { status: 400 });
  const pwErr = validatePassword(body.password);
  if (pwErr) return NextResponse.json({ error: pwErr }, { status: 400 });

  const existing = await db.select({ id: players.id }).from(players).where(sql`lower(${players.name}) = lower(${name})`).limit(1);
  if (existing.length) return NextResponse.json({ error: "That street name is taken" }, { status: 409 });

  const w = getWorld();
  try {
    const [p] = await db
      .insert(players)
      .values({
        name,
        token: newToken(),
        passwordHash: await hashPassword(body.password as string),
        look: sanitizeLook(body.look),
        season: currentSeason(),
        state: { ...defaultState(), trainingStep: 0, _tutorialStep: 0 },
        x: w.spawn.x,
        y: w.spawn.y,
      })
      .returning();
    return sessionResponse(p);
  } catch {
    return NextResponse.json({ error: "That street name is taken" }, { status: 409 });
  }
}
