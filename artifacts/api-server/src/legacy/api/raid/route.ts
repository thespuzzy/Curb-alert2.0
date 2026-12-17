import { NextResponse } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { players, properties } from "@/db/schema";
import { currentSeason } from "@/lib/season";
import { getPlayerByToken } from "@/lib/server/players";
import { saveConflict, saveVersion } from "@/lib/server/save-version";
import { validateGameplay } from "@/lib/server/gameplay";
import { securityLevel, hasSecurityCameras } from "@/lib/game/commerce";
import { getWorld } from "@/lib/game/world";
import { sanitizeState } from "@/lib/game/types";
import { Engine } from "@/lib/game/engine";
import { stealBoxItem, boxInReach } from "@/lib/game/raid-boxes";
import { tradeLocks } from "@/lib/game/trading";

export const dynamic = "force-dynamic";
const callbacks = { toast() {}, modal() {}, died() {}, busted() {}, heist() {} };
const fail = (message: string, status = 400) => NextResponse.json({ error: message }, { status });

/** A verified, timed heist is required; both account rows lock in id order. */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (!body || !["inspect", "take"].includes(body.action) || !Number.isSafeInteger(body.buildingId)) return fail("Invalid raid request.");
  const found = await getPlayerByToken(body.token);
  if (!found) return fail("Unauthorized.", 401);
  if (found.wiped) return fail("Season changed. Reload to continue.", 409);
  const season = currentSeason(), world = getWorld(), building = world.buildings[body.buildingId];
  if (!building || building.id === world.home.id) return fail("This property cannot be raided.");
  return db.transaction(async tx => {
    // Find the potential owner, then recheck the deed after both account locks.
    const [candidate] = await tx.select().from(properties).where(and(eq(properties.season, season), eq(properties.buildingId, building.id)));
    if (!candidate || candidate.ownerId === found.player.id) return fail("No other player's boxes are available here.");
    const accounts = await tx.select().from(players).where(inArray(players.id, [found.player.id, candidate.ownerId])).orderBy(players.id).for("update");
    const thief = accounts.find(p => p.id === found.player.id), owner = accounts.find(p => p.id === candidate.ownerId);
    if (!thief || !owner || thief.season !== season || owner.season !== season) return fail("Property owner is unavailable.", 409);
    const conflict = saveConflict(thief, body.saveVersion);
    if (conflict) return conflict;
    if (tradeLocks(thief.state, thief.id) || tradeLocks(owner.state, owner.id)) return fail("A player is currently trading. Try again later.", 409);
    const [deed] = await tx.select().from(properties).where(and(eq(properties.season, season), eq(properties.buildingId, building.id))).for("update");
    if (!deed || deed.ownerId !== owner.id) return fail("Property ownership changed.", 409);
    const deeds = await tx.select({ deed: properties, ownerState: players.state }).from(properties)
      .innerJoin(players, eq(players.id, properties.ownerId)).where(eq(properties.season, season));
    const owned = deeds.map(({ deed: p, ownerState }) => ({ ...p, security: securityLevel(ownerState, p.buildingId),
      cameras: hasSecurityCameras(ownerState, world.buildings[p.buildingId]), ownerName: "", labCollectedAt: p.labCollectedAt?.getTime() ?? null }));
    const verified = validateGameplay(thief, body, owned);
    if (verified instanceof Response) return verified;
    const e = new Engine(thief.id, verified.state, verified.x, verified.y, callbacks, verified.simulation);
    const h = e.heist, now = Date.now();
    if (!h || h.building.id !== building.id || now >= h.startedAt + h.timeLimit * 1000) return fail("Enter the property and finish before police arrive.");
    const victim = sanitizeState(owner.state);
    const boxes = victim.houseBoxes[String(building.id)] ?? [];
    if (body.action === "take") {
      if (!Number.isSafeInteger(body.boxId) || typeof body.key !== "string" || !Number.isSafeInteger(body.quantity)) return fail("Invalid loot request.");
      const box = boxes.find(b => b.id === body.boxId);
      if (!box || !boxInReach(box, h.playerX ?? 50, h.playerY ?? 84)) return fail("Move closer to the box.");
      if (now < (verified.simulation.lootAt ?? h.startedAt) + 800) return fail("Wait before searching again.");
      try { stealBoxItem(verified.state, victim, building.id, body.boxId, body.key, body.quantity); }
      catch (error) { return fail(error instanceof Error ? error.message : "Could not take loot."); }
      verified.simulation.lootAt = now;
      // Preserve all owner metadata and untouched gameplay, invalidating stale writers.
      await tx.update(players).set({ state: { ...(owner.state as object), houseBoxes: victim.houseBoxes, _saveVersion: saveVersion(owner.state) + 1 } }).where(eq(players.id, owner.id));
    }
    const version = saveVersion(thief.state) + 1;
    await tx.update(players).set({
      state: { ...(thief.state as object), ...verified.state, _simulation: verified.simulation, _saveVersion: version },
      x: verified.x, y: verified.y, angle: verified.angle, inCar: verified.inCar, lastSeen: new Date(now),
    }).where(eq(players.id, thief.id));
    return NextResponse.json({ saveVersion: version, state: verified.state, boxes });
  });
}
