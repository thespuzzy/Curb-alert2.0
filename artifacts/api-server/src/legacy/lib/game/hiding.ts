import { collidesBuilding, type World } from "./world";

export interface HidingSpot {
  x: number;
  y: number;
  kind: "bush" | "dumpster" | "can";
}

const cache = new WeakMap<World, HidingSpot[]>();
/** Shared gameplay/render positions, independent of world-generation RNG. */
export function hidingSpots(world: World): HidingSpot[] {
  const cached = cache.get(world);
  if (cached) return cached;
  const spots: HidingSpot[] = world.trash.map(b => ({
    x: b.x,
    y: b.y,
    kind: b.kind === "dumpster" ? "dumpster" : "can",
  }));
  for (const b of world.buildings) {
    if (!["house", "mansion", "hotdog"].includes(b.kind)) continue;
    const x = b.x + 22;
    const y = b.doorSide === "bottom" ? b.y + b.h + 28 : b.y - 28;
    if (!collidesBuilding(world, x, y, 18)) spots.push({ x, y, kind: "bush" });
  }
  cache.set(world, spots);
  return spots;
}

/** Segment/rectangle clipping: even narrow buildings block police sight. */
export function clearPoliceSight(world: World, from: {x:number;y:number}, to: {x:number;y:number}): boolean {
  const dx = to.x - from.x, dy = to.y - from.y;
  for (const b of world.buildings) {
    if (Math.max(from.x, to.x) < b.x || Math.min(from.x, to.x) > b.x + b.w ||
        Math.max(from.y, to.y) < b.y || Math.min(from.y, to.y) > b.y + b.h) continue;
    let lo = 0, hi = 1;
    let misses = false;
    for (const [p, v, min, max] of [[from.x, dx, b.x, b.x + b.w], [from.y, dy, b.y, b.y + b.h]]) {
      if (Math.abs(v) < 1e-9) { if (p < min || p > max) misses = true; }
      else {
        const a = (min - p) / v, c = (max - p) / v;
        lo = Math.max(lo, Math.min(a, c)); hi = Math.min(hi, Math.max(a, c));
      }
    }
    if (!misses && lo <= hi) return false;
  }
  return true;
}
