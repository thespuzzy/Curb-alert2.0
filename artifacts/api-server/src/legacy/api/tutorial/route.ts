import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { players } from "@/db/schema";
import { getPlayerByToken } from "@/lib/server/players";
import { tutorialStep, TUTORIAL_LENGTH } from "@/lib/game/tutorial";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const raw = await req.json().catch(() => null);
  const body = (raw && typeof raw === "object" ? raw : {}) as { token?: unknown; step?: unknown };
  const found = await getPlayerByToken(body.token);
  if (!found) return NextResponse.json({ error: "Please log in again." }, { status: 401 });
  if (typeof body.step !== "number" || !Number.isInteger(body.step) || body.step < 0 || body.step >= TUTORIAL_LENGTH) {
    return NextResponse.json({ error: "Unknown tutorial step." }, { status: 400 });
  }
  const expected = body.step;
  return db.transaction(async tx => {
    const [player] = await tx.select().from(players).where(eq(players.id, found.player.id)).for("update");
    const current = tutorialStep(player.state);
    if (current === null) return NextResponse.json({ step: TUTORIAL_LENGTH });
    // Repeating the last acknowledged step is safe after a lost response.
    if (current === expected + 1) return NextResponse.json({ step: current });
    if (current !== expected) {
      return NextResponse.json({ error: "Continue the tutorial in order. Refresh to resume your saved step." }, { status: 409 });
    }
    const next = current + 1;
    // Only onboarding metadata changes. Preserve gameplay, runtime and revision.
    await tx.update(players).set({ state: { ...(player.state as Record<string, unknown>), _tutorialStep: next } })
      .where(eq(players.id, player.id));
    return NextResponse.json({ step: next });
  });
}
