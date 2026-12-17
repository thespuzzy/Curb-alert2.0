import { NextResponse } from "next/server";
import { and, eq, gt, inArray, or, sql } from "drizzle-orm";
import { randomInt, randomUUID } from "crypto";
import { StreetActionBody } from "@workspace/api-zod";
import { db } from "@/db";
import { players, properties, streetSessions } from "@/db/schema";
import { getPlayerByToken } from "@/lib/server/players";
import { saveConflict, saveVersion } from "@/lib/server/save-version";
import { validateGameplay } from "@/lib/server/gameplay";
import { sanitizeState } from "@/lib/game/types";
import { Engine } from "@/lib/game/engine";
import { simulationOf, exportSimulation } from "@/lib/game/simulation";
import { WEAPONS } from "@/lib/game/weapons";
import { clearPoliceSight } from "@/lib/game/hiding";
import { blockOf, getWorld, randomRoadPoint } from "@/lib/game/world";
import { securityLevel, hasSecurityCameras } from "@/lib/game/commerce";
import { tradeLocks } from "@/lib/game/trading";
import { tradeSafety } from "@/lib/server/trade-safety";
import { tutorialRequired, tutorialStep } from "@/lib/game/tutorial";
import { TOTAL_INTERACTIVE_STEPS } from "@/lib/game/interactive-tutorial";
import type { StreetRace } from "@/lib/game/street-rivals";

export const dynamic = "force-dynamic";
class StreetError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
function deny(message: string, status = 400): never { throw new StreetError(message, status); }
const callbacks = { toast() {}, modal() {}, died() {}, busted() {}, heist() {} };

export async function POST(req: Request) {
  const parsed = StreetActionBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid street action." }, { status: 400 });
  const body = parsed.data, found = await getPlayerByToken(body.token);
  if (!found) return NextResponse.json({ error: "An account is required." }, { status: 401 });
  try {
    return await db.transaction(async tx => {
      await tx.execute(sql`select pg_advisory_xact_lock(67121002)`);
      const now = Date.now();
      const related = [eq(streetSessions.actorId, found.player.id), eq(streetSessions.peerId, found.player.id)];
      if (body.targetId) related.push(eq(streetSessions.actorId, body.targetId), eq(streetSessions.peerId, body.targetId));
      const records = await tx.select().from(streetSessions).where(and(gt(streetSessions.expiresAt, new Date(now)), or(...related)));
      const races = () => records.filter(r => r.kind === "race" && [r.actorId, r.peerId].includes(found.player.id)).map(r => r.data as StreetRace);
      if (body.action === "list") return NextResponse.json({ races: races() });
      const raceRow = records.find(r => r.kind === "race" && r.id === body.raceId);
      const race = raceRow?.data as StreetRace | undefined;
      if (body.raceId && (!race || !race.players.includes(found.player.id))) deny("Race not found.", 404);
      const peerId = race ? race.players.find(p => p !== found.player.id) : body.targetId;
      if (!peerId || peerId === found.player.id) deny("Choose another player.");
      const locked = await tx.select().from(players).where(inArray(players.id, [found.player.id, peerId])).orderBy(players.id).for("update");
      const me = locked.find(p => p.id === found.player.id)!, peer = locked.find(p => p.id === peerId);
      const conflict = saveConflict(me, body.saveVersion);
      if (conflict) return conflict;
      if (tradeLocks(me.state, me.id)) return NextResponse.json({ code: "TRADE_LOCKED", error: "Finish your trade first." }, { status: 409 });
      if (!peer?.passwordHash || peer.season !== me.season) deny("That player is unavailable.", 403);
      if (sanitizeState(me.state).trainingStep < TOTAL_INTERACTIVE_STEPS || sanitizeState(peer!.state).trainingStep < TOTAL_INTERACTIVE_STEPS) deny("Finish training before street interactions.", 403);
      if (tradeLocks(peer!.state, peer!.id) || tutorialRequired(tutorialStep(peer!.state))) deny("That player is busy.", 403);
      const safety = tradeSafety(me.state), otherSafety = tradeSafety(peer!.state);
      if (safety.blocked.includes(peerId) || otherSafety.blocked.includes(me.id)) deny("That interaction is unavailable.", 403);
      const deeds = await tx.select({ deed: properties, ownerState: players.state }).from(properties)
        .innerJoin(players, eq(players.id, properties.ownerId)).where(eq(properties.season, me.season));
      const owned = deeds.map(({ deed: p, ownerState }) => ({ ...p, security: securityLevel(ownerState, p.buildingId), cameras: hasSecurityCameras(ownerState, getWorld().buildings[p.buildingId]), ownerName: "", labCollectedAt: p.labCollectedAt?.getTime() ?? null }));
      const verified = validateGameplay(me, body, owned);
      if (verified instanceof Response) return verified;
      const engine = new Engine(me.id, verified.state, verified.x, verified.y, callbacks, verified.simulation);
      engine.owned = new Map(owned.map(o => [o.buildingId, o]));
      const peerState = sanitizeState(peer!.state), world = getWorld();
      const distance = Math.hypot(verified.x - peer!.x, verified.y - peer!.y);
      const online = now - peer!.lastSeen.getTime() < 15000;
      const visible = clearPoliceSight(world, verified, peer!);
      const peerRuntime = simulationOf(peer!).runtime;
      if (peerRuntime?.heist || engine.heist || engine.hiding) deny("Finish the interior or hiding interaction first.", 403);
      const pairReceipts = records.filter(r => r.actorId === me.id && r.peerId === peerId || r.actorId === peerId && r.peerId === me.id);
      let message = "";
      if (body.action === "handoff") {
        if (!online || !visible || distance > 56 || verified.inCar || peer!.inCar || peerRuntime?.hiding) deny("Meet the other player on foot, in sight and within reach.");
        if (!otherSafety.allowInvites) deny("That player is not accepting street interactions.", 403);
        if (pairReceipts.some(r => r.kind === "handoff")) deny("Wait before doing another handoff with this player.");
        const reward = engine.state.crewPerks.includes("respect") ? 90 : 75;
        engine.state.cash += reward; engine.state.xp += 20; engine.state.stats.coopOps++; engine.emit("player_coop");
        await tx.insert(streetSessions).values({ id: randomUUID(), actorId: me.id, peerId, kind: "handoff", data: {}, expiresAt: new Date(now + 45000) });
        message = `Street handoff complete. +$${reward} and 20 XP.`;
      } else if (body.action === "hit") {
        const strike = engine.lastStrike, weapon = strike && WEAPONS[strike.weapon];
        if (!online || !visible || peerRuntime?.hiding || !strike || !weapon || engine.time - strike.at > 1.2 ||
            now - peer!.lastSeen.getTime() > 5000 || Math.hypot(strike.x - peer!.x, strike.y - peer!.y) > weapon.range ||
            !clearPoliceSight(world, strike, peer!)) deny("No recent weapon strike reached that player.");
        if (peerState.crewId && peerState.crewId === engine.state.crewId) deny("You cannot attack your own crew.");
        const bearing = Math.atan2(peer!.y - strike!.y, peer!.x - strike!.x);
        const angle = Math.abs(Math.atan2(Math.sin(bearing - strike!.angle), Math.cos(bearing - strike!.angle)));
        if (angle > 0.95) deny("Face the player before attacking.");
        // One real replayed strike can damage only one real player, once.
        const receiptId = `hit:${me.id}:${me.season}`;
        if (records.some(r => r.id === receiptId &&
            ((r.data as { serial?: number }).serial ?? 0) >= strike!.serial)) deny("That strike was already resolved.");
        const lastHit = records.find(r => r.id === receiptId)?.data as { wallAt?: number } | undefined;
        if (lastHit?.wallAt && now - lastHit.wallAt < weapon!.cooldown * 1000 - 25) deny("Wait for the weapon cooldown.");
        const victim = new Engine(peer!.id, peerState, peer!.x, peer!.y, callbacks, simulationOf(peer!));
        const damage = Math.round(weapon!.damage * (peerState.crewPerks.includes("convoy") && peer!.inCar ? 0.75 : 1));
        victim.state.health -= damage; engine.state.stars = Math.max(engine.state.stars, 1);
        engine.state.xp += 15; engine.emit("player_tag");
        if (victim.state.health <= 0) {
          const wanted = victim.state.stars > 0;
          victim.die("Defeated in street combat");
          if (wanted && distance <= 470) {
            const reward = engine.state.crewPerks.includes("bounties") ? 416 : 320;
            engine.state.cash += reward; engine.state.xp += 45; engine.state.stats.bounties++; engine.emit("player_bounty");
            message = `Wanted rival defeated. Bounty +$${reward}.`;
          }
        }
        await tx.update(players).set({ state: { ...(peer!.state as object), ...victim.state, _simulation: exportSimulation(victim), _saveVersion: saveVersion(peer!.state) + 1 }, x: victim.x, y: victim.y, inCar: !!victim.car }).where(eq(players.id, peerId));
        const receipt = { id: receiptId, actorId: me.id, peerId, kind: "hit", data: { serial: strike!.serial, wallAt: now }, expiresAt: new Date(now + 37 * 86400000) };
        await tx.insert(streetSessions).values(receipt).onConflictDoUpdate({ target: streetSessions.id, set: { data: receipt.data, peerId, expiresAt: receipt.expiresAt } });
        message ||= `Hit ${peer!.name} for ${damage}.`;
      } else if (body.action === "raceInvite") {
        if (!online || !visible || !verified.inCar || !peer!.inCar || distance > 105) deny("Pull up beside another driver in sight.");
        if (!otherSafety.allowInvites) deny("That player is not accepting invitations.", 403);
        if (records.some(r => r.kind === "race" && ((r.data as StreetRace).players.some(p => p === me.id || p === peerId)))) deny("One of you already has a race or a recent race result.");
        const options = world.dealers.filter(d => Math.hypot(d.x - engine.x, d.y - engine.y) > 900 && Math.hypot(d.x - engine.x, d.y - engine.y) < 2600);
        const dest = options.length ? options[randomInt(options.length)] : world.dealers[0];
        const b = blockOf(dest.x, dest.y), goal = randomRoadPoint(b.bx, b.by);
        const value: StreetRace = { id: randomUUID(), players: [me.id, peerId], names: [me.name, peer!.name], status: "invited", goal, expiresAt: now + 30000, winner: null };
        const record = { id: value.id, actorId: me.id, peerId, kind: "race", data: value, expiresAt: new Date(value.expiresAt) };
        await tx.insert(streetSessions).values(record); records.push(record); message = "Race invitation sent. The other driver must accept.";
      } else if (body.action === "raceAccept") {
        if (!race || race.status !== "invited" || race.players[1] !== me.id) deny("No invitation to accept.");
        if (!online || !visible || !verified.inCar || !peer!.inCar || distance > 130) deny("Both drivers must still be together.");
        race!.status = "active"; race!.expiresAt = now + 120000;
        await tx.update(streetSessions).set({ data: race, expiresAt: new Date(race!.expiresAt) }).where(eq(streetSessions.id, race!.id)); message = "Race started. First driver to the checkpoint wins $350.";
      } else if (body.action === "raceDecline") {
        if (!race || race.status !== "invited") deny("That invitation has ended.");
        race!.status = "declined";
        await tx.update(streetSessions).set({ data: race }).where(eq(streetSessions.id, race!.id)); message = "Race invitation declined.";
      } else if (body.action === "raceFinish") {
        if (!race || race.status !== "active" || !verified.inCar || Math.hypot(engine.x - race.goal.x, engine.y - race.goal.y) > 80) deny("Drive to the active race checkpoint before finishing.");
        race!.status = "won"; race!.winner = me.id;
        const reward = engine.state.crewPerks.includes("bounties") ? 455 : 350;
        engine.state.cash += reward; engine.state.xp += 55; engine.state.stats.races++; engine.emit("player_race");
        await tx.update(streetSessions).set({ data: race }).where(eq(streetSessions.id, race!.id)); message = `Race won. +$${reward} and 55 XP.`;
      } else deny("Unknown street action.");
      const state = sanitizeState(engine.state), version = saveVersion(me.state) + 1;
      await tx.update(players).set({ state: { ...(me.state as object), ...state, _simulation: verified.simulation, _saveVersion: version },
        x: verified.x, y: verified.y, angle: verified.angle, inCar: verified.inCar, lastSeen: new Date() }).where(eq(players.id, me.id));
      return NextResponse.json({ races: races(), state, saveVersion: version, message });
    });
  } catch (error) {
    if (!(error instanceof StreetError)) throw error;
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
}
