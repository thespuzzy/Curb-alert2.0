import { BLOCK_PX, NB, WORLD_PX, blockOf, randomRoadPoint, randomSidewalkPoint, type Building, type TrashBin } from "./world";
import { ITEMS } from "./types";
// Use the simulation's seeded RNG so event positions are identical on the
// server's authoritative replay, never the browser's global Math.random.
import { gameMath as Math } from "./simulation-random";

/**
 * Random street events.
 *
 * Everything here runs inside `Engine.update`, which the deterministic replay
 * journals tick-for-tick, so an event rolls, spawns and pays out identically on
 * the server. The engine persists the active event, gates and cooldown in its
 * runtime so reconnecting cannot reroll a payout or reset its deadline.
 */

export type StreetEventKind =
  | "curb_flash"
  | "street_race"
  | "mugging"
  | "lost_wallet"
  | "police_checkpoint"
  | "dealer_flash";

export interface StreetEventGate { x: number; y: number }

export interface StreetEvent {
  id: string;
  kind: StreetEventKind;
  title: string;
  desc: string;
  /** Where the event is anchored (banner / beacon). */
  x: number;
  y: number;
  startedAt: number;
  expiresAt: number;
  reward: number;
  done: boolean;
  /** Ordered checkpoints for races and speed traps. */
  gates: StreetEventGate[];
  gateIndex: number;
  /** NPC involved in a mugging. */
  npcId: number | null;
  /** Dealer involved in a flash connect. */
  dealerId: string | null;
  /** Bonus curb spawned by a flash drop. */
  curbId: string | null;
}

export interface StreetEventDef {
  kind: StreetEventKind;
  title: string;
  desc: string;
  /** Seconds the event stays on the street. */
  duration: number;
  reward: number;
  /** Minimum seconds between events. */
  cooldown: number;
}

export const STREET_EVENT_DEFS: Record<StreetEventKind, StreetEventDef> = {
  curb_flash: {
    kind: "curb_flash",
    title: "🛋️ Curbside Flash Drop",
    desc: "Someone dumped a haul on the curb. First one there grabs it.",
    duration: 90,
    reward: 0,
    cooldown: 195,
  },
  street_race: {
    kind: "street_race",
    title: "🏁 Midnight Sprint",
    desc: "Hit all 3 checkpoints before the clock runs out. Cash prize.",
    duration: 80,
    reward: 420,
    cooldown: 260,
  },
  mugging: {
    kind: "mugging",
    title: "🔪 Street Mugging",
    desc: "A mugger is working someone over. Drop them before they bolt.",
    duration: 75,
    reward: 260,
    cooldown: 225,
  },
  lost_wallet: {
    kind: "lost_wallet",
    title: "👛 Dropped Wallet",
    desc: "A fat wallet hit the pavement. Walk over it to pick it up.",
    duration: 70,
    reward: 180,
    cooldown: 205,
  },
  police_checkpoint: {
    kind: "police_checkpoint",
    title: "🚔 Speed Trap",
    desc: "Run both checkpoint gates above 45 MPH for a street payout.",
    duration: 85,
    reward: 340,
    cooldown: 245,
  },
  dealer_flash: {
    kind: "dealer_flash",
    title: "💊 Flash Connect",
    desc: "A connect is giving away a free bag. Reach them before they bounce.",
    duration: 60,
    reward: 0,
    cooldown: 215,
  },
};

export const STREET_EVENT_ORDER: StreetEventKind[] = [
  "curb_flash",
  "street_race",
  "mugging",
  "lost_wallet",
  "police_checkpoint",
  "dealer_flash",
];

/** Value of the flash-drop loot, paid out through the normal curb path. */
export const FLASH_DROP_ITEMS: (keyof typeof ITEMS)[] = ["goldchain", "watch", "laptop", "cash"];

/** A mugger is tougher than a pedestrian but still drops fast. */
export const MUGGER_HP = 45;

/** How close you must be to a gate to count it. */
export const GATE_RADIUS = 46;
/** How close you must be to pick up a dropped wallet. */
export const PICKUP_RADIUS = 26;
/** Speed (px/s) needed to clear a speed-trap gate. ~45 MPH at the HUD scale. */
export const SPEED_TRAP_MIN = 95;

/** Pick a spot near the player, biased to the current district. */
export function eventSpotNear(x: number, y: number, minBlocks = 0, maxBlocks = 3, road = false) {
  const { bx, by } = blockOf(x, y);
  for (let i = 0; i < 14; i++) {
    const span = maxBlocks - minBlocks;
    const tbx = Math.max(0, Math.min(NB - 1, bx + Math.floor((Math.random() * 2 - 1) * (span + 1)) + (Math.random() < 0.5 ? 0 : minBlocks)));
    const tby = Math.max(0, Math.min(NB - 1, by + Math.floor((Math.random() * 2 - 1) * (span + 1)) + (Math.random() < 0.5 ? 0 : minBlocks)));
    const p = road ? randomRoadPoint(tbx, tby) : randomSidewalkPoint(tbx, tby);
    if (Math.hypot(p.x - x, p.y - y) > 90 && Math.hypot(p.x - x, p.y - y) < BLOCK_PX * (maxBlocks + 1.5)) return p;
  }
  return { x: Math.max(20, Math.min(WORLD_PX - 20, x + 260)), y: Math.max(20, Math.min(WORLD_PX - 20, y + 260)) };
}

/** Choose the next event kind, avoiding an immediate repeat. */
export function rollStreetEvent(rng: () => number, lastKind: StreetEventKind | null): StreetEventKind {
  const pool = STREET_EVENT_ORDER.filter((k) => k !== lastKind);
  return pool[Math.floor(rng() * pool.length)];
}

/** Spread checkpoints out so a race or trap actually crosses the district. */
export function eventGates(x: number, y: number, count: number): StreetEventGate[] {
  const gates: StreetEventGate[] = [];
  let px = x;
  let py = y;
  for (let i = 0; i < count; i++) {
    const p = eventSpotNear(px, py, 1, 4, true);
    gates.push(p);
    px = p.x;
    py = p.y;
  }
  return gates;
}

/** A flash drop is placed on a curb near a residential doorway. */
export function flashDropSpot(world: { buildings: Building[]; trash: TrashBin[] }, x: number, y: number) {
  const { bx, by } = blockOf(x, y);
  const homes = world.buildings.filter((b) => b.bx === bx && b.by === by && (b.kind === "house" || b.kind === "mansion" || b.kind === "apartment" || b.kind === "traphouse"));
  const list = homes.length ? homes : world.buildings.filter((b) => b.kind === "house" || b.kind === "mansion" || b.kind === "apartment" || b.kind === "traphouse");
  const b = list[Math.floor(Math.random() * list.length)];
  const ex = b.doorX + (Math.random() < 0.5 ? -26 : 26);
  const ey = b.doorSide === "top" ? b.y - 20 : b.y + b.h + 20;
  return { x: Math.max(14, Math.min(WORLD_PX - 14, ex)), y: Math.max(14, Math.min(WORLD_PX - 14, ey)) };
}
