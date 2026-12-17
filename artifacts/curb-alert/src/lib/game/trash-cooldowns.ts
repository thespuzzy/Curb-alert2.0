import { TRASH_COOLDOWN } from "./balance";
import { getWorld, getTrainingWorld, trashBinKey } from "./world";

export interface TrashProgress {
  /** Seconds played, not wall time: pausing and going offline do not refill bins. */
  trashClock: number;
  /** Expiry in trashClock seconds, keyed by stable world location. */
  trashCooldowns: Record<string, number>;
}

export const MAX_TRASH_COOLDOWNS = 1024;

export function sanitizeTrashProgress(raw: unknown): TrashProgress {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<TrashProgress>;
  const trashClock = typeof r.trashClock === "number" && Number.isFinite(r.trashClock)
    ? Math.max(0, Math.min(1e12, r.trashClock)) : 0;
  const trashCooldowns: Record<string, number> = {};
  if (r.trashCooldowns && typeof r.trashCooldowns === "object" && !Array.isArray(r.trashCooldowns)) {
    let count = 0;
    // Iterate known locations rather than trusting arbitrary save keys or payload size.
    for (const bin of [...getWorld().trash, ...getTrainingWorld().trash]) {
      const key = trashBinKey(bin);
      if (!Object.hasOwn(r.trashCooldowns, key)) continue;
      const expiry = r.trashCooldowns[key];
      if (typeof expiry !== "number" || !Number.isFinite(expiry) || expiry <= trashClock) continue;
      trashCooldowns[key] = Math.min(expiry, trashClock + TRASH_COOLDOWN);
      if (++count >= MAX_TRASH_COOLDOWNS) break;
    }
  }
  return { trashClock, trashCooldowns };
}

/** Older tabs, unload beacons and old clients must not erase a newer search. */
export function mergeTrashProgress(a: unknown, b: unknown): TrashProgress {
  const left = sanitizeTrashProgress(a), right = sanitizeTrashProgress(b);
  const trashCooldowns = { ...left.trashCooldowns };
  for (const [key, expiry] of Object.entries(right.trashCooldowns)) {
    trashCooldowns[key] = Math.max(trashCooldowns[key] ?? 0, expiry);
  }
  return sanitizeTrashProgress({
    trashClock: Math.max(left.trashClock, right.trashClock),
    trashCooldowns,
  });
}
