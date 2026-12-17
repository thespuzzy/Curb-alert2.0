import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { TradeActionBody } from "@workspace/api-zod";
import { inArray, eq } from "drizzle-orm";
import { db } from "@/db";
import { players } from "@/db/schema";
import { getPlayerByToken } from "@/lib/server/players";
import { saveConflict, saveVersion } from "@/lib/server/save-version";
import { sanitizeState } from "@/lib/game/types";
import { currentSeason } from "@/lib/season";
import { activeTrade, exchangeItems, tradeOf, tradeView, validateOffer, type TradeRecord } from "@/lib/game/trading";
import { tutorialRequired, tutorialStep } from "@/lib/game/tutorial";
import { simulationOf } from "@/lib/game/simulation";
import { compatibilityResponse } from "@/lib/server/gameplay";
import { blockedBetween, inviteRejection, inviteRetryAt, recordDecline, recordInvite } from "@/lib/server/trade-safety";
import { completionReceipt, tradeHistoryOf, tradeHistoryPage } from "@/lib/game/trading";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const parsed = TradeActionBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid trade request." }, { status: 400 });
  const body = parsed.data;
  const found = await getPlayerByToken(body.token);
  if (!found) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const me = found.player;
  // History is read-only and scoped solely by the authenticated token. It does
  // not require a current peer, touch heartbeats or acknowledge a save revision.
  if (body.action === "history") {
    try {
      return NextResponse.json(tradeHistoryPage(me.state, body.before), {
        headers: { "Cache-Control": "private, no-store" },
      });
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "Invalid history page." }, { status: 400 });
    }
  }
  const observed = tradeOf(me.state);
  const otherId = body.action === "invite" ? body.targetId
    : observed ? (observed.inviter === me.id ? observed.recipient : observed.inviter) : null;
  const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });
  if (otherId === null) {
    return body.action === "poll" ? NextResponse.json({ trade: null }) : fail("This trade is no longer available.", 409);
  }
  if (typeof otherId !== "number" || !Number.isSafeInteger(otherId) || otherId <= 0 || otherId === me.id) return fail("Select another player.");

  return db.transaction(async tx => {
    // Every two-player operation locks in ID order, before any write. Ordinary
    // saves/property actions use the same player row lock, so cannot interleave.
    const locked = await tx.select().from(players).where(inArray(players.id, [me.id, otherId]))
      .orderBy(players.id).for("update");
    const mine = locked.find(p => p.id === me.id)!;
    const peer = locked.find(p => p.id === otherId);
    const now = Date.now();
    let t = tradeOf(mine.state);
    if (!peer) {
      if (body.action === "invite" || !t || t.id !== observed?.id) return fail("Player not found.", 404);
      if (t.status !== "completed") {
        t = { ...t, status: "cancelled", reason: "The other player is no longer available. No items moved." };
        await tx.update(players).set({ state: { ...(mine.state as object), _trade: t } }).where(eq(players.id, mine.id));
      }
      return NextResponse.json({ trade: tradeView(t, me.id), saveVersion: saveVersion(mine.state) });
    }
    const peerTrade = tradeOf(peer.state);
    const write = async (trade: TradeRecord) => {
      for (const p of [mine, peer]) {
        await tx.update(players).set({ state: { ...(p.state as object), _trade: trade } }).where(eq(players.id, p.id));
      }
      return NextResponse.json({ trade: tradeView(trade, me.id), saveVersion: saveVersion(mine.state) });
    };
    if (body.action === "invite") {
      const rejection = inviteRejection(mine.state, mine.id, peer.state, peer.id);
      if (rejection) return fail(rejection, 403);
      if (activeTrade(t, now) || activeTrade(peerTrade, now)) return fail("One of you already has an active trade.", 409);
      const retryAt = inviteRetryAt(mine.state, peer.id, now);
      if (retryAt > now) {
        const retryAfter = Math.ceil((retryAt - now) / 1000);
        return NextResponse.json({ code: "TRADE_INVITE_LIMIT", retryAfter,
          error: `Please wait ${retryAfter} seconds before inviting this player again. Invitations are limited, with longer waits after declines.` },
        { status: 429, headers: { "Retry-After": String(retryAfter) } });
      }
      const conflict = saveConflict(mine, body.saveVersion);
      if (conflict) return conflict;
      if (mine.season !== currentSeason() || peer.season !== mine.season ||
          now - peer.lastSeen.getTime() >= 15_000) return fail("That player is offline.");
      if (sanitizeState(mine.state).trainingStep < 6 || sanitizeState(peer.state).trainingStep < 6 || tutorialRequired(tutorialStep(mine.state)) || tutorialRequired(tutorialStep(peer.state))) {
        return fail("Both players must complete the tutorial first.");
      }
      try { simulationOf(mine); simulationOf(peer); } catch (error) { return compatibilityResponse(error); }
      mine.state = { ...(mine.state as object), _tradeSafety: recordInvite(mine.state, now) };
      t = { id: randomUUID(), inviter: me.id, recipient: peer.id, names: [mine.name, peer.name],
        status: "invited", revision: 0, offers: [{}, {}], confirmed: [false, false],
        versions: [saveVersion(mine.state), -1], seen: [now, 0], created: now };
      return write(t);
    }
    if (!t || t.id !== observed?.id ||
        (t.inviter !== otherId && t.recipient !== otherId)) return fail("Trade changed. Refresh the trade panel.", 409);
    if (body.action !== "poll" && body.id !== t.id) return fail("This trade is no longer available.", 409);
    if (t.status === "completed" || t.status === "cancelled") {
      return NextResponse.json({ trade: tradeView(t, me.id), saveVersion: saveVersion(mine.state) });
    }
    if (peerTrade?.id !== t.id) {
      // A peer may have started another trade after expiry or a season reset.
      // Release only this obsolete record; never overwrite the peer's new one.
      t = { ...t, status: "cancelled", confirmed: [false, false], reason: "The other player left this trade. No items moved." };
      await tx.update(players).set({ state: { ...(mine.state as object), _trade: t } }).where(eq(players.id, mine.id));
      return NextResponse.json({ trade: tradeView(t, me.id), saveVersion: saveVersion(mine.state) });
    }
    if (!activeTrade(t, now) || mine.season !== peer.season || mine.season !== currentSeason()) {
      return write({ ...t, status: "cancelled", confirmed: [false, false], reason: "Trade expired or a player disconnected. No items moved." });
    }
    const inviter = t.inviter === mine.id ? mine : peer;
    const recipient = t.recipient === mine.id ? mine : peer;
    // Checked under the same ordered row locks as accept/confirm. A block
    // invalidates negotiations too; disabling invitations only affects invites.
    if (blockedBetween(mine.state, mine.id, peer.state, peer.id) ||
        (t.status === "invited" && inviteRejection(inviter.state, inviter.id, recipient.state, recipient.id))) {
      return write({ ...t, status: "cancelled", confirmed: [false, false],
        reason: "Trade ended because of a block or invitation preference. No items moved." });
    }
    const side = t.inviter === me.id ? 0 : 1;
    t = structuredClone(t);
    if (body.action === "cancel") {
      if (t.status === "invited" && side === 1) {
        inviter.state = { ...(inviter.state as object), _tradeSafety: recordDecline(inviter.state, recipient.id, now) };
      }
      t.status = "cancelled";
      t.confirmed = [false, false];
      t.reason = "Trade cancelled or declined. No items moved.";
      return write(t);
    }
    if (body.action === "poll") {
      t.seen[side] = now;
      return write(t);
    }
    if (body.revision !== t.revision) return fail("The offer changed. Review both offers before confirming again.", 409);
    if (body.action === "accept") {
      if (side !== 1 || t.status !== "invited") return fail("Only the invited player can accept.", 409);
      const conflict = saveConflict(mine, body.saveVersion);
      if (conflict) return conflict;
      t.status = "negotiating";
      t.versions[1] = saveVersion(mine.state);
      t.seen[1] = now;
      t.revision++;
      return write(t);
    }
    if (t.status !== "negotiating") return fail("Wait for the invitation to be accepted.", 409);
    const ordered = t.inviter === mine.id ? [mine, peer] : [peer, mine];
    if (ordered.some((p, i) => saveVersion(p.state) !== t!.versions[i])) {
      return write({ ...t, status: "cancelled", confirmed: [false, false], reason: "A saved inventory changed. No items moved. Reload before trading again." });
    }
    const states = ordered.map(p => sanitizeState(p.state));
    let completedBags: ReturnType<typeof exchangeItems> | null = null;
    try {
      if (body.action === "offer") {
        t.offers[side] = validateOffer(body.offer, states[side].inventory);
        t.confirmed = [false, false];
        t.revision++;
      } else {
        // Check ownership and both post-exchange capacities on *each* confirmation.
        const bags = exchangeItems(states[0], states[1], t.offers);
        t.confirmed[side] = true;
        if (t.confirmed.every(Boolean)) {
          t.status = "completed";
          completedBags = bags;
        }
      }
    } catch (error) { return fail(error instanceof Error ? error.message : "Invalid trade."); }
    // Database failures must escape the transaction callback, so neither
    // inventory nor either receipt can commit on a partially failed transfer.
    if (completedBags) {
      for (let i = 0; i < ordered.length; i++) {
        const p = ordered[i];
        const history = tradeHistoryOf(p.state);
        const receipt = completionReceipt(t, p.id, now);
        await tx.update(players).set({ state: { ...(p.state as object),
          inventory: completedBags[i], _saveVersion: saveVersion(p.state) + 1, _trade: t,
          _tradeHistory: history.some(r => r.id === t!.id) ? history : [receipt, ...history] } }).where(eq(players.id, p.id));
      }
      return NextResponse.json({ trade: tradeView(t, me.id), saveVersion: saveVersion(mine.state) + 1 });
    }
    t.seen[side] = now;
    return write(t);
  });
}
