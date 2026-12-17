/** Server-owned, account-lifetime metadata. Never accept this from a snapshot. */
export interface TradeSafety {
  allowInvites: boolean;
  blocked: number[];
  sent: number[];
  declines: Record<string, { count: number; at: number; until: number }>;
}
export const INVITE_WINDOW_MS = 10 * 60_000;
export const DECLINE_WINDOW_MS = 24 * 60 * 60_000;
export function tradeSafety(raw: unknown): TradeSafety {
  const stored = (raw as { _tradeSafety?: Partial<TradeSafety> } | null)?._tradeSafety;
  return { allowInvites: stored?.allowInvites ?? true, blocked: [...(stored?.blocked ?? [])],
    sent: [...(stored?.sent ?? [])], declines: { ...(stored?.declines ?? {}) } };
}
export function safetyMetadata(raw: unknown) {
  return { _tradeSafety: tradeSafety(raw) };
}
export function blockedBetween(a: unknown, aId: number, b: unknown, bId: number) {
  return tradeSafety(a).blocked.includes(bId) || tradeSafety(b).blocked.includes(aId);
}
export function inviteRejection(sender: unknown, senderId: number, recipient: unknown, recipientId: number) {
  if (blockedBetween(sender, senderId, recipient, recipientId)) return "Trading is blocked between these players.";
  if (!tradeSafety(recipient).allowInvites) return "That player is not accepting trade invitations.";
  return null;
}
export function inviteRetryAt(raw: unknown, targetId: number, now: number): number {
  const safety = tradeSafety(raw);
  const recent = safety.sent.filter(t => t > now - INVITE_WINDOW_MS);
  return Math.max(recent.length ? recent[recent.length - 1] + 30_000 : 0,
    recent.length >= 5 ? recent[recent.length - 5] + INVITE_WINDOW_MS : 0,
    safety.declines[String(targetId)]?.until ?? 0);
}
export function recordInvite(raw: unknown, now: number): TradeSafety {
  const safety = tradeSafety(raw);
  safety.sent = [...safety.sent.filter(t => t > now - INVITE_WINDOW_MS), now];
  safety.declines = Object.fromEntries(Object.entries(safety.declines).filter(([, d]) => d.at > now - DECLINE_WINDOW_MS));
  return safety;
}
export function recordDecline(raw: unknown, recipientId: number, now: number): TradeSafety {
  const safety = tradeSafety(raw);
  const previous = safety.declines[String(recipientId)];
  const count = previous && previous.at > now - DECLINE_WINDOW_MS ? Math.min(3, previous.count + 1) : 1;
  safety.declines[String(recipientId)] = { count, at: now, until: now + [5 * 60_000, 30 * 60_000, DECLINE_WINDOW_MS][count - 1] };
  return safety;
}
