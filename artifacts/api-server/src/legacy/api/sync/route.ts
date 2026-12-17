import { getWorld } from "@/lib/game/world";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { players, properties, friendships } from "@/db/schema";
import { securityLevel, hasSecurityCameras } from "@/lib/game/commerce";
import { and, eq, gt, ne } from "drizzle-orm";
import { currentSeason, nextWipeAt } from "@/lib/season";
import { sanitizeState } from "@/lib/game/types";
import { savedVehicleColor } from "@/lib/game/vehicle-custom";
import { getPlayerByToken, stateOf } from "@/lib/server/players";
import { sanitizeLook } from "@/lib/game/look";
import { saveConflict, saveVersion } from "@/lib/server/save-version";
import { validateGameplay } from "@/lib/server/gameplay";
import { TOTAL_INTERACTIVE_STEPS } from "@/lib/game/interactive-tutorial";
import { tutorialMetadata } from "@/lib/game/tutorial";
import { tradeLocks, tradeOf, activeTrade, tradeHistoryMetadata } from "@/lib/game/trading";
import { safetyMetadata, tradeSafety } from "@/lib/server/trade-safety";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    token?: string; x?: number; y?: number; angle?: number; inCar?: boolean; state?: unknown; saveVersion?: number; inputs?: unknown; replayVersion?: unknown;
  };
  const found = await getPlayerByToken(body.token);
  if (!found) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const me = found.player;
  const season = currentSeason();

  if (found.wiped) {
    return NextResponse.json({ wiped: true, state: stateOf(me), saveVersion: saveVersion(me.state), x: me.x, y: me.y, season, wipeAt: nextWipeAt() });
  }
  if (!body.state || typeof body.state !== "object" || Array.isArray(body.state)) {
    return NextResponse.json({ error: "Missing player snapshot" }, { status: 400 });
  }

  // Check the revision under the same row lock as the write. Rejected snapshots
  // cannot mutate any gameplay field, position, or cooldown.
  const result = await db.transaction(async (tx) => {
    const [saved] = await tx.select().from(players)
      .where(eq(players.id, me.id)).for("update");
    const conflict = saveConflict(saved, body.saveVersion);
    if (conflict) return conflict;
    if (tradeLocks(saved.state, me.id)) return NextResponse.json({
      code: "TRADE_LOCKED", error: "Finish or cancel your trade in Friends before saving.",
    }, { status: 409 });
    const deeds = await tx.select({ deed: properties, ownerState: players.state }).from(properties)
      .innerJoin(players, eq(players.id, properties.ownerId)).where(eq(properties.season, season));
    const verified = validateGameplay(saved, body, deeds.map(({ deed: p, ownerState }) => ({
      ...p, security: securityLevel(ownerState, p.buildingId), cameras: hasSecurityCameras(ownerState, getWorld().buildings[p.buildingId]), ownerName: "", labCollectedAt: p.labCollectedAt?.getTime() ?? null,
    })));
    if (verified instanceof Response) return verified;
    const { state, simulation } = verified;
    const progress = { trashClock: state.trashClock, trashCooldowns: state.trashCooldowns };
    const version = saveVersion(saved.state) + 1;
    await tx
      .update(players)
      .set({
        x: verified.x,
        y: verified.y,
        angle: verified.angle,
        inCar: verified.inCar,
        state: { ...state, ...tutorialMetadata(saved.state), ...safetyMetadata(saved.state), ...tradeHistoryMetadata(saved.state), _trade: tradeOf(saved.state), _saveVersion: version, _simulation: simulation },
        lastSeen: new Date(),
      })
      .where(eq(players.id, me.id));
    const trade = tradeOf(saved.state);
    return { trashProgress: progress, saveVersion: version,
      tradeInviteName: activeTrade(trade) && trade.status === "invited" && trade.recipient === me.id &&
        tradeSafety(saved.state).allowInvites && !tradeSafety(saved.state).blocked.includes(trade.inviter) ? trade.names[0] : null };
  });
  if (result instanceof Response) {
    if (result.status === 409 || result.status === 422) {
      const details = await result.clone().json().catch(() => ({}));
      console.warn("Save verification rejected:", details.code, details.error);
    }
    return result;
  }

  const since = new Date(Date.now() - 15000);
  const [online, owned, friends] = await Promise.all([
    db
      .select({ id: players.id, name: players.name, x: players.x, y: players.y, angle: players.angle, inCar: players.inCar, state: players.state, look: players.look })
      .from(players)
      .where(and(eq(players.season, season), gt(players.lastSeen, since), ne(players.id, me.id)))
      .limit(60),
    db
      .select({ buildingId: properties.buildingId, ownerId: properties.ownerId, ownerName: players.name, lab: properties.lab, labCollectedAt: properties.labCollectedAt, ownerState: players.state })
      .from(properties)
      .innerJoin(players, eq(players.id, properties.ownerId))
      .where(eq(properties.season, season)),
    db.select({ friendId: friendships.friendId }).from(friendships).where(eq(friendships.playerId, me.id)),
  ]);
  const friendSet = new Set(friends.map((f) => f.friendId));

  return NextResponse.json({
    ...result,
    season,
    wipeAt: nextWipeAt(),
    others: (sanitizeState(me.state).trainingStep < TOTAL_INTERACTIVE_STEPS ? [] : online.filter(o => sanitizeState(o.state).trainingStep >= TOTAL_INTERACTIVE_STEPS)).map((o) => ({
      id: o.id,
      name: o.name,
      x: o.x,
      y: o.y,
      angle: o.angle,
      inCar: o.inCar,
      vehicleModel: sanitizeState(o.state).vehicleModel,
      vehicleColor: savedVehicleColor(o.state),
      vehicleCustom: sanitizeState(o.state).activeVehicleCustom,
      weapon: sanitizeState(o.state).equippedWeapon,
      crewTag: sanitizeState(o.state).crewTag,
      crewColor: sanitizeState(o.state).crewColor,
      stars: sanitizeState(o.state).stars,
      friend: friendSet.has(o.id),
      look: sanitizeLook(o.look),
    })),
    owned: owned.map((o) => ({
      buildingId: o.buildingId,
      ownerId: o.ownerId,
      ownerName: o.ownerName,
      lab: o.lab,
      security: securityLevel(o.ownerState, o.buildingId),
      cameras: hasSecurityCameras(o.ownerState, getWorld().buildings[o.buildingId]),
      labCollectedAt: o.labCollectedAt ? o.labCollectedAt.getTime() : null,
    })),
  });
}
