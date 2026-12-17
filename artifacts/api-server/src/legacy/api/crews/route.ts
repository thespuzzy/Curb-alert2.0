import { NextResponse } from "next/server";
import { and, eq, inArray, sql } from "drizzle-orm";
import { randomUUID } from "crypto";
import { CrewActionBody } from "@workspace/api-zod";
import { db } from "@/db";
import { players, properties, streetCrews, crewMemberships, crewInvitations } from "@/db/schema";
import { getPlayerByToken } from "@/lib/server/players";
import { saveConflict, saveVersion } from "@/lib/server/save-version";
import { validateGameplay } from "@/lib/server/gameplay";
import { tradeLocks } from "@/lib/game/trading";
import { sanitizeState } from "@/lib/game/types";
import { securityLevel } from "@/lib/game/commerce";
import { tradeSafety } from "@/lib/server/trade-safety";
import { CREW_COLORS, CREW_CREATION_FEE, CREW_EMBLEMS, CREW_PERKS, cleanCrewName, cleanCrewTag, type Crew, type CrewPerkId } from "@/lib/game/crews";

export const dynamic = "force-dynamic";
class CrewError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
function deny(message: string, status = 400): never { throw new CrewError(message, status); }

export async function POST(req: Request) {
  const parsed = CrewActionBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid crew request." }, { status: 400 });
  const body = parsed.data;
  const found = await getPlayerByToken(body.token);
  if (!found) return NextResponse.json({ error: "Sign in with an account first." }, { status: 401 });
  const id = found.player.id;
  try {
    return await db.transaction(async tx => {
      // Serialize crew membership/treasury operations across processes. Player
      // rows are then locked in id order, the same order used by atomic trades.
      await tx.execute(sql`select pg_advisory_xact_lock(67121001)`);
      const rows = await tx.select().from(streetCrews);
      const crews = rows.map(r => structuredClone(r.data) as Crew);
      const directory = async () => {
        const invites = await tx.select().from(crewInvitations).where(eq(crewInvitations.playerId, id));
        const members = crews.flatMap(c => c.members.map(m => m.id));
        const peers = members.length ? await tx.select({ id: players.id, lastSeen: players.lastSeen }).from(players).where(inArray(players.id, members)) : [];
        const online = new Set(peers.filter(p => Date.now() - p.lastSeen.getTime() < 15000).map(p => p.id));
        return {
          crews: crews.map(c => ({ ...c, members: c.members.map(m => ({ ...m, online: online.has(m.id) })) })),
          invitations: invites.flatMap(i => { const c = crews.find(c => c.id === i.crewId); return c ? [{ crewId: c.id, crewName: c.name }] : []; }),
        };
      };
      if (body.action === "list") return NextResponse.json(await directory());
      let mine = crews.find(c => c.members.some(m => m.id === id));
      const selected = crews.find(c => c.id === body.crewId);
      const lockIds = [...new Set([id, ...(mine?.members.map(m => m.id) ?? []), ...(selected?.members.map(m => m.id) ?? []), ...(body.targetId ? [body.targetId] : [])])].sort((a, b) => a - b);
      const locked = await tx.select().from(players).where(inArray(players.id, lockIds)).orderBy(players.id).for("update");
      const me = locked.find(p => p.id === id)!;
      const conflict = saveConflict(me, body.saveVersion);
      if (conflict) return conflict;
      if (tradeLocks(me.state, id)) return NextResponse.json({ code: "TRADE_LOCKED", error: "Finish or cancel your trade first." }, { status: 409 });
      const deeds = await tx.select({ deed: properties, ownerState: players.state }).from(properties)
        .innerJoin(players, eq(players.id, properties.ownerId)).where(eq(properties.season, me.season));
      const verified = validateGameplay(me, body, deeds.map(({ deed: p, ownerState }) => ({
        ...p, security: securityLevel(ownerState, p.buildingId), ownerName: "", labCollectedAt: p.labCollectedAt?.getTime() ?? null,
      })));
      if (verified instanceof Response) return verified;
      const member = mine?.members.find(m => m.id === id);
      const boss = () => { if (!mine || member?.role !== "boss") deny("Only the crew boss can do that.", 403); return mine!; };
      const officer = () => { if (!mine || !["boss", "enforcer"].includes(member?.role ?? "")) deny("Only the boss or an enforcer can invite players.", 403); return mine!; };
      let changed: Crew | undefined;
      const affected = new Set<number>([id]);
      if (body.action === "create") {
        if (mine) deny("Leave your current crew first.", 409);
        const name = cleanCrewName(body.name), tag = cleanCrewTag(body.tag);
        if (name.length < 3 || tag.length < 2) deny("Use a crew name of 3–24 characters and a tag of 2–5 letters or numbers.");
        if (crews.some(c => c.name.toLowerCase() === name.toLowerCase() || c.tag === tag)) deny("That crew name or tag is already taken.", 409);
        if (verified.state.cash < CREW_CREATION_FEE) deny("Crew registration costs $250.");
        if (!CREW_COLORS.some(c => c.hex === body.color) || !CREW_EMBLEMS.includes(body.emblem ?? "")) deny("Choose a listed color and emblem.");
        verified.state.cash -= CREW_CREATION_FEE;
        mine = { id: randomUUID(), name, tag, color: body.color!, emblem: body.emblem!, motto: body.motto ?? "", leaderId: id, leaderName: me.name,
          createdAt: Date.now(), treasury: 0, xp: 0, level: 1, perks: [], joinPolicy: body.joinPolicy ?? "open",
          members: [{ id, name: me.name, role: "boss", joinedAt: Date.now(), contributed: 0, online: true }] };
        crews.push(mine); changed = mine;
        await tx.insert(streetCrews).values({ id: mine.id, nameKey: name.toLowerCase(), tagKey: tag, data: mine });
        await tx.insert(crewMemberships).values({ playerId: id, crewId: mine.id });
      } else if (body.action === "join" || body.action === "accept") {
        if (mine) deny("You already belong to a crew.", 409);
        if (!selected || selected.joinPolicy === "closed") deny("This crew is closed.");
        if (selected.members.length >= 40) deny("This crew is full.");
        if (body.action === "accept" || selected.joinPolicy === "invite") {
          const [inv] = await tx.select().from(crewInvitations).where(and(eq(crewInvitations.playerId, id), eq(crewInvitations.crewId, selected.id)));
          if (!inv || Date.now() - inv.createdAt.getTime() > 7 * 86400000) deny("You need a current invitation.", 403);
        }
        selected.members.push({ id, name: me.name, role: "recruit", joinedAt: Date.now(), contributed: 0, online: true });
        mine = selected; changed = selected;
        await tx.insert(crewMemberships).values({ playerId: id, crewId: mine.id });
        await tx.delete(crewInvitations).where(eq(crewInvitations.playerId, id));
      } else if (body.action === "decline") {
        if (!body.crewId) deny("Choose an invitation.");
        await tx.delete(crewInvitations).where(and(eq(crewInvitations.playerId, id), eq(crewInvitations.crewId, body.crewId!)));
      } else if (body.action === "leave") {
        if (!mine) deny("You do not belong to a crew.");
        if (member?.role === "boss") deny("The boss must disband the crew before leaving.");
        mine!.members = mine!.members.filter(m => m.id !== id); changed = mine;
        await tx.delete(crewMemberships).where(eq(crewMemberships.playerId, id)); mine = undefined;
      } else if (body.action === "deposit") {
        if (!mine || !member) deny("Join a crew first.", 403);
        const amount = body.amount;
        if (!amount || verified.state.cash < amount || mine!.treasury + amount > 1e12) deny("Enter an affordable whole-dollar deposit.");
        verified.state.cash -= amount!;
        mine!.treasury += amount!; member!.contributed += amount!; mine!.xp += Math.min(1000, amount!); mine!.level = 1 + Math.floor(mine!.xp / 1000); changed = mine;
      } else if (body.action === "perk") {
        const c = boss(), perk = CREW_PERKS[body.perkId as CrewPerkId];
        if (!perk || c.perks.includes(perk.id)) deny("Choose a perk your crew has not unlocked.");
        if (c.treasury < perk.cost) deny("The crew treasury cannot afford that perk.");
        c.treasury -= perk.cost; c.perks.push(perk.id); changed = c;
        c.members.forEach(m => affected.add(m.id));
      } else if (body.action === "invite") {
        const c = officer(), target = locked.find(p => p.id === body.targetId);
        if (c.joinPolicy === "closed") deny("Reopen recruitment before inviting.");
        if (!target?.passwordHash || target.id === id) deny("Choose another real account.");
        if (crews.some(c => c.members.some(m => m.id === target!.id))) deny("That player already belongs to a crew.");
        const theirSafety = tradeSafety(target!.state), mySafety = tradeSafety(me.state);
        if (theirSafety.blocked.includes(id) || mySafety.blocked.includes(target!.id) || !theirSafety.allowInvites) deny("That player is not accepting invitations.", 403);
        await tx.insert(crewInvitations).values({ crewId: c.id, playerId: target!.id }).onConflictDoNothing();
      } else if (body.action === "role" || body.action === "kick") {
        const c = boss(), target = c.members.find(m => m.id === body.targetId);
        if (!target || target.id === id) deny("Choose another crew member.");
        if (body.action === "role") {
          if (!body.role) deny("Choose a crew role.");
          target!.role = body.role!;
        } else {
          c.members = c.members.filter(m => m.id !== target!.id); affected.add(target!.id);
          await tx.delete(crewMemberships).where(eq(crewMemberships.playerId, target!.id));
        }
        changed = c;
      } else if (body.action === "policy") {
        const c = boss();
        if (!body.joinPolicy) deny("Choose a recruitment policy.");
        c.joinPolicy = body.joinPolicy!; changed = c;
      } else if (body.action === "disband") {
        const c = boss(); c.members.forEach(m => affected.add(m.id));
        await tx.delete(streetCrews).where(eq(streetCrews.id, c.id));
        crews.splice(crews.indexOf(c), 1); mine = undefined;
      } else deny("Unknown crew action.");
      if (changed) await tx.update(streetCrews).set({ data: changed }).where(eq(streetCrews.id, changed.id));
      const decorate = (state: ReturnType<typeof sanitizeState>, playerId: number) => {
        const c = crews.find(c => c.members.some(m => m.id === playerId));
        return { ...state, crewId: c?.id ?? null, crewTag: c?.tag ?? null, crewColor: c?.color ?? null, crewPerks: c?.perks ?? [] };
      };
      const state = decorate(verified.state, id), version = saveVersion(me.state) + 1;
      await tx.update(players).set({ state: { ...(me.state as object), ...state, _simulation: verified.simulation, _saveVersion: version },
        x: verified.x, y: verified.y, angle: verified.angle, inCar: verified.inCar, lastSeen: new Date() }).where(eq(players.id, id));
      // Changing another member's authoritative perks/identity invalidates their
      // old writer revision rather than rebasing and overwriting their assets.
      for (const peerId of affected) {
        if (peerId === id) continue;
        const peer = locked.find(p => p.id === peerId)!;
        await tx.update(players).set({ state: { ...(peer.state as object), ...decorate(sanitizeState(peer.state), peerId), _saveVersion: saveVersion(peer.state) + 1 } }).where(eq(players.id, peerId));
      }
      return NextResponse.json({ ...await directory(), state, saveVersion: version });
    });
  } catch (error) {
    if (!(error instanceof CrewError)) throw error;
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
}
