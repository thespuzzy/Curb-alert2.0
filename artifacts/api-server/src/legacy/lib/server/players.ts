import { db } from "@/db";
import { players, properties } from "@/db/schema";
import { eq, ne } from "drizzle-orm";
import { currentSeason } from "@/lib/season";
import { defaultState, sanitizeState, type PlayerState } from "@/lib/game/types";
import { getWorld } from "@/lib/game/world";
import { saveVersion } from "./save-version";
import { tutorialMetadata } from "@/lib/game/tutorial";
import { safetyMetadata } from "./trade-safety";
import { tradeHistoryMetadata } from "@/lib/game/trading";

export type PlayerRow = typeof players.$inferSelect;

/** Loads a player by token, wiping their progress if a new monthly season started. */
export async function getPlayerByToken(token: unknown, allowPasswordSetup = false): Promise<{ player: PlayerRow; wiped: boolean } | null> {
  if (typeof token !== "string" || token.length < 10) return null;
  const rows = await db.select().from(players).where(eq(players.token, token)).limit(1);
  const p = rows[0];
  if (!p) return null;
  // Legacy device credentials may only reclaim their existing character by
  // setting a password, never enter gameplay as an anonymous guest.
  if (!p.passwordHash && !allowPasswordSetup) return null;
  const season = currentSeason();
  if (p.season !== season) {
    const w = getWorld();
    const fresh = defaultState();
    const updated = await db.transaction(async (tx) => {
      const [locked] = await tx.select().from(players).where(eq(players.id, p.id)).for("update");
      if (locked.season === season) return locked;
      const [reset] = await tx.update(players)
        .set({ season, state: { ...fresh, skills: sanitizeState(locked.state).skills,
          trainingStep: sanitizeState(locked.state).trainingStep, trainingProgress: sanitizeState(locked.state).trainingProgress,
          crewId: sanitizeState(locked.state).crewId, crewTag: sanitizeState(locked.state).crewTag,
          crewColor: sanitizeState(locked.state).crewColor, crewPerks: sanitizeState(locked.state).crewPerks,
          ...tutorialMetadata(locked.state), ...safetyMetadata(locked.state), ...tradeHistoryMetadata(locked.state), _saveVersion: saveVersion(locked.state) + 1 },
          x: w.spawn.x, y: w.spawn.y, inCar: false })
        .where(eq(players.id, p.id)).returning();
      return reset;
    });
    // purge stale season properties
    await db.delete(properties).where(ne(properties.season, season));
    return { player: updated, wiped: true };
  }
  return { player: p, wiped: false };
}

export function stateOf(p: PlayerRow): PlayerState {
  return sanitizeState(p.state);
}
