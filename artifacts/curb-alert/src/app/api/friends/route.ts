import { NextResponse } from "next/server";
import { FriendActionBody } from "@workspace/api-zod";
import { db } from "@/db";
import { players, friendships, friendRequests } from "@/db/schema";
import { and, eq, or, sql, inArray } from "drizzle-orm";
import { getPlayerByToken } from "@/lib/server/players";
import { districtAt, DISTRICTS } from "@/lib/game/world";
import { currentSeason } from "@/lib/season";
import { blockedBetween, tradeSafety } from "@/lib/server/trade-safety";
import { activeTrade, tradeOf } from "@/lib/game/trading";

export const dynamic = "force-dynamic";

const requestPair = (a: number, b: number) => or(
  and(eq(friendRequests.senderId, a), eq(friendRequests.recipientId, b)),
  and(eq(friendRequests.senderId, b), eq(friendRequests.recipientId, a)),
);

export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("token");
  const found = await getPlayerByToken(token);
  if (!found) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const rows = await db
    .select({ id: players.id, name: players.name, x: players.x, y: players.y, lastSeen: players.lastSeen, season: players.season })
    .from(friendships)
    .innerJoin(players, eq(players.id, friendships.friendId))
    .where(eq(friendships.playerId, found.player.id));
  const season = currentSeason();
  const safety = tradeSafety(found.player.state);
  const blocked = safety.blocked.length ? await db.select({ id: players.id, name: players.name })
    .from(players).where(inArray(players.id, safety.blocked)) : [];
  // Do not select presence, coordinates, district, or state for pending peers.
  const incoming = await db.select({ id: friendRequests.id, playerId: players.id, name: players.name })
    .from(friendRequests).innerJoin(players, eq(players.id, friendRequests.senderId))
    .where(eq(friendRequests.recipientId, found.player.id));
  const outgoing = await db.select({ id: friendRequests.id, playerId: players.id, name: players.name })
    .from(friendRequests).innerJoin(players, eq(players.id, friendRequests.recipientId))
    .where(eq(friendRequests.senderId, found.player.id));
  return NextResponse.json({
    incoming,
    outgoing,
    allowInvites: safety.allowInvites,
    blocked,
    friends: rows.map((r) => ({
      id: r.id,
      name: r.name,
      online: r.season === season && Date.now() - r.lastSeen.getTime() < 15000,
      district: DISTRICTS[districtAt(r.x, r.y)].name,
      x: r.x,
      y: r.y,
    })),
  });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { token?: string; name?: string } | null;
  const found = await getPlayerByToken(body?.token);
  if (!found) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const target = await db.select().from(players).where(sql`lower(${players.name}) = lower(${name})`).limit(1);
  if (!target[0]) return NextResponse.json({ error: "No player with that name" }, { status: 404 });
  if (target[0].id === found.player.id) return NextResponse.json({ error: "You can't friend yourself (even if you're your own best friend)" }, { status: 400 });
  return db.transaction(async tx => {
    const locked = await tx.select().from(players)
      .where(inArray(players.id, [found.player.id, target[0].id])).orderBy(players.id).for("update");
    const me = locked.find(p => p.id === found.player.id);
    const peer = locked.find(p => p.id === target[0].id);
    if (!me || !peer) return NextResponse.json({ error: "Player not found." }, { status: 404 });
    if (blockedBetween(me.state, me.id, peer.state, peer.id)) {
      return NextResponse.json({ error: "Cannot add a friend while either player has blocked the other." }, { status: 403 });
    }
    const [friend] = await tx.select({ id: friendships.id }).from(friendships)
      .where(and(eq(friendships.playerId, me.id), eq(friendships.friendId, peer.id))).limit(1);
    if (friend) return NextResponse.json({ ok: true, status: "friends" });
    const [existing] = await tx.select().from(friendRequests).where(requestPair(me.id, peer.id));
    if (existing) return NextResponse.json({ ok: true,
      status: existing.senderId === me.id ? "outgoing" : "incoming" });
    await tx.insert(friendRequests).values({ senderId: me.id, recipientId: peer.id });
    return NextResponse.json({ ok: true, status: "outgoing" });
  });
}

/** Preferences use the player row lock, serializing with invites and transfers. */
export async function PATCH(req: Request) {
  const parsed = FriendActionBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid friend or privacy request." }, { status: 400 });
  const body = parsed.data;
  if (body.action === "accept" || body.action === "decline" || body.action === "cancel") {
    const found = await getPlayerByToken(body.token);
    if (!found) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    const requestId = body.requestId;
    if (requestId === undefined || !Number.isSafeInteger(requestId)) {
      return NextResponse.json({ error: "Choose a request." }, { status: 400 });
    }
    const [observed] = await db.select().from(friendRequests).where(eq(friendRequests.id, requestId));
    const meId = found.player.id;
    if (!observed || (body.action === "cancel" ? observed.senderId : observed.recipientId) !== meId) {
      return NextResponse.json({ error: "Request not found." }, { status: 404 });
    }
    return db.transaction(async tx => {
      const locked = await tx.select().from(players)
        .where(inArray(players.id, [observed.senderId, observed.recipientId])).orderBy(players.id).for("update");
      // Re-read after locking: a block, cancellation, or another response may
      // have deleted this request while we waited.
      const [pending] = await tx.select().from(friendRequests).where(eq(friendRequests.id, observed.id));
      if (!pending) return NextResponse.json({ error: "Request no longer pending." }, { status: 409 });
      const sender = locked.find(p => p.id === pending.senderId);
      const recipient = locked.find(p => p.id === pending.recipientId);
      if (!sender || !recipient) return NextResponse.json({ error: "Player not found." }, { status: 404 });
      if (body.action === "accept") {
        if (blockedBetween(sender.state, sender.id, recipient.state, recipient.id)) {
          return NextResponse.json({ error: "Cannot accept while either player has blocked the other." }, { status: 403 });
        }
        await tx.insert(friendships).values([
          { playerId: sender.id, friendId: recipient.id },
          { playerId: recipient.id, friendId: sender.id },
        ]).onConflictDoNothing();
      }
      await tx.delete(friendRequests).where(eq(friendRequests.id, pending.id));
      return NextResponse.json({ ok: true });
    });
  }
  const found = await getPlayerByToken(body.token);
  if (!found) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (body.action === "preferences" && typeof body.allowInvites !== "boolean") {
    return NextResponse.json({ error: "Choose whether to allow trade invitations." }, { status: 400 });
  }
  const allowInvites = body.allowInvites === true;
  const requestedTarget = body.targetId;
  let targetId: number | null = null;
  if (body.action !== "preferences") {
    const [target] = await db.select({ id: players.id }).from(players).where(
      requestedTarget !== undefined && Number.isSafeInteger(requestedTarget) ? eq(players.id, requestedTarget)
        : sql`lower(${players.name}) = lower(${body.name?.trim() ?? ""})`,
    ).limit(1);
    if (!target) return NextResponse.json({ error: "No player with that name." }, { status: 404 });
    if (target.id === found.player.id) return NextResponse.json({ error: "You cannot block yourself." }, { status: 400 });
    targetId = target.id;
  }
  return db.transaction(async tx => {
    const observed = tradeOf(found.player.state);
    const peerId = observed && (observed.inviter === found.player.id ? observed.recipient : observed.inviter);
    const locked = await tx.select().from(players)
      .where(inArray(players.id, [found.player.id, ...(peerId ? [peerId] : []), ...(targetId ? [targetId] : [])]))
      .orderBy(players.id).for("update");
    const me = locked.find(p => p.id === found.player.id)!;
    const trade = tradeOf(me.state);
    const currentPeer = trade && (trade.inviter === me.id ? trade.recipient : trade.inviter);
    const cancel = activeTrade(trade) && (
      (body.action === "block" && currentPeer === targetId) ||
      (body.action === "preferences" && !allowInvites && trade.status === "invited" && trade.recipient === me.id));
    if (cancel && currentPeer !== peerId) {
      return NextResponse.json({ error: "Your trade changed. Please retry the privacy change." }, { status: 409 });
    }
    const safety = tradeSafety(me.state);
    if (body.action === "preferences") safety.allowInvites = allowInvites;
    else if (body.action === "block" && !safety.blocked.includes(targetId!)) safety.blocked.push(targetId!);
    else if (body.action === "unblock") safety.blocked = safety.blocked.filter(id => id !== targetId);
    if (body.action === "block") await tx.delete(friendRequests).where(requestPair(me.id, targetId!));
    const ended = cancel ? { ...trade!, status: "cancelled" as const, confirmed: [false, false],
      reason: "Trade ended because of a block or invitation preference. No items moved." } : null;
    await tx.update(players).set({ state: { ...(me.state as object), _tradeSafety: safety,
      ...(ended ? { _trade: ended } : {}) } }).where(eq(players.id, me.id));
    const peer = locked.find(p => p.id === currentPeer);
    if (ended && peer && tradeOf(peer.state)?.id === trade!.id) {
      await tx.update(players).set({ state: { ...(peer.state as object), _trade: ended } }).where(eq(players.id, peer.id));
    }
    return NextResponse.json({ ok: true });
  });
}

export async function DELETE(req: Request) {
  const body = (await req.json().catch(() => null)) as { token?: string; friendId?: number } | null;
  const found = await getPlayerByToken(body?.token);
  if (!found) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!Number.isSafeInteger(body?.friendId)) return NextResponse.json({ error: "Choose a friend." }, { status: 400 });
  const me = found.player.id;
  const f = body!.friendId!;
  await db.transaction(async tx => {
    await tx.select({ id: players.id }).from(players).where(inArray(players.id, [me, f])).orderBy(players.id).for("update");
    await tx.delete(friendRequests).where(requestPair(me, f));
    await tx
    .delete(friendships)
    .where(
      or(
        and(eq(friendships.playerId, me), eq(friendships.friendId, f)),
        and(eq(friendships.playerId, f), eq(friendships.friendId, me)),
      ),
    );
  });
  return NextResponse.json({ ok: true });
}
