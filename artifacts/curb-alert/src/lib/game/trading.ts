import { capacityOf, isFood, ITEMS, weightOf, type PlayerState } from "./types";

export type Offer = Record<string, number>;
/** Server-owned, participant-oriented snapshot. Never reconstructed from a live offer. */
export interface TradeReceipt {
  id: string;
  peerId: number;
  peerName: string;
  completedAt: number;
  sent: Offer;
  received: Offer;
}
export interface TradeHistoryPage {
  receipts: TradeReceipt[];
  nextCursor: string | null;
}
export function tradeHistoryOf(raw: unknown): TradeReceipt[] {
  return (raw as { _tradeHistory?: TradeReceipt[] } | null)?._tradeHistory ?? [];
}
/** Call only with the locked server state, never a submitted snapshot. */
export function tradeHistoryMetadata(raw: unknown) {
  return { _tradeHistory: tradeHistoryOf(raw) };
}
export function completionReceipt(t: TradeRecord, playerId: number, completedAt: number): TradeReceipt {
  if (t.status !== "completed" || (playerId !== t.inviter && playerId !== t.recipient)) {
    throw new Error("Only participants can receive a completed trade receipt.");
  }
  const side = t.inviter === playerId ? 0 : 1;
  return { id: t.id, peerId: side === 0 ? t.recipient : t.inviter, peerName: t.names[1 - side],
    completedAt, sent: { ...t.offers[side] }, received: { ...t.offers[1 - side] } };
}
export function tradeHistoryPage(raw: unknown, before?: string): TradeHistoryPage {
  const history = tradeHistoryOf(raw);
  const start = before === undefined ? 0 : history.findIndex(r => r.id === before) + 1;
  if (before !== undefined && start === 0) throw new Error("History page no longer available. Refresh your history.");
  const receipts = history.slice(start, start + 20);
  return { receipts, nextCursor: start + receipts.length < history.length ? receipts.at(-1)!.id : null };
}
export interface TradeRecord {
  id: string;
  inviter: number;
  recipient: number;
  names: [string, string];
  status: "invited" | "negotiating" | "completed" | "cancelled";
  revision: number;
  offers: [Offer, Offer];
  confirmed: [boolean, boolean];
  versions: [number, number];
  seen: [number, number];
  created: number;
  reason?: string;
}
export interface TradeView {
  id: string;
  inviter: number;
  peerId: number;
  peerName: string;
  status: TradeRecord["status"];
  revision: number;
  mine: Offer;
  theirs: Offer;
  myConfirmed: boolean;
  peerConfirmed: boolean;
  reason?: string;
}

export const TRADE_HEARTBEAT_MS = 30_000;
export function tradeOf(raw: unknown): TradeRecord | null {
  return (raw as { _trade?: TradeRecord } | null)?._trade ?? null;
}
export function activeTrade(t: TradeRecord | null, now = Date.now()): t is TradeRecord {
  if (!t || !["invited", "negotiating"].includes(t.status)) return false;
  return now - t.created < (t.status === "invited" ? 60_000 : 600_000) &&
    now - t.seen[0] < TRADE_HEARTBEAT_MS &&
    (t.status === "invited" || now - t.seen[1] < TRADE_HEARTBEAT_MS);
}
export function tradeLocks(raw: unknown, playerId: number) {
  const t = tradeOf(raw);
  return activeTrade(t) && (t.status === "negotiating" || t.inviter === playerId);
}
export function tradeView(t: TradeRecord, id: number): TradeView {
  const side = t.inviter === id ? 0 : 1;
  const peer = side === 0 ? 1 : 0;
  return { id: t.id, inviter: t.inviter, peerId: side === 0 ? t.recipient : t.inviter,
    peerName: t.names[peer], status: t.status, revision: t.revision,
    mine: t.offers[side], theirs: t.offers[peer],
    myConfirmed: t.confirmed[side], peerConfirmed: t.confirmed[peer], reason: t.reason };
}
export function validateOffer(raw: unknown, inventory: Offer): Offer {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || Object.keys(raw).length > Object.keys(ITEMS).length) {
    throw new Error("Invalid item offer.");
  }
  const offer: Offer = {};
  for (const [key, n] of Object.entries(raw)) {
    if (!Object.hasOwn(ITEMS, key) || isFood(key)) throw new Error("Only carried non-food items can be traded.");
    if (typeof n !== "number" || !Number.isSafeInteger(n) || n <= 0 ||
        !Object.hasOwn(inventory, key) || n > inventory[key]) throw new Error("You no longer own the offered quantity.");
    offer[key] = n;
  }
  return offer;
}
/** Compute both resulting bags before mutating either authoritative player. */
export function exchangeItems(a: PlayerState, b: PlayerState, offers: [Offer, Offer]): [Offer, Offer] {
  const states = [a, b];
  const checked = offers.map((o, i) => validateOffer(o, states[i].inventory));
  if (!Object.keys(checked[0]).length && !Object.keys(checked[1]).length) throw new Error("Add at least one item to trade.");
  return states.map((s, i) => {
    const bag = { ...s.inventory };
    for (const [key, n] of Object.entries(checked[i])) {
      bag[key] -= n;
      if (!bag[key]) delete bag[key];
    }
    for (const [key, n] of Object.entries(checked[1 - i])) bag[key] = (bag[key] ?? 0) + n;
    if (weightOf(bag) > capacityOf(s)) throw new Error(`${i === 0 ? "The inviter's" : "The invited player's"} bag has insufficient capacity. Change the offer or cancel and free space.`);
    return bag;
  }) as [Offer, Offer];
}
