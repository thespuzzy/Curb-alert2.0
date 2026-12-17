import { gameMath as Math } from "./simulation-random";
import { WORLD_PX, blockOf, collidesBuilding, randomSidewalkPoint } from "./world";
import { randomLook, type Look } from "./look";
import type { Engine } from "./engine";

/**
 * Rookie bots: deterministic AI locals who hold down the block so the street
 * never feels dead, even when no real players are around.
 *
 * Determinism rules (the server replays inputs and compares player state):
 * - Only the seeded RNG (`gameMath`) is used here — never global Math.random,
 *   Date.now, or network-only data such as `engine.others`.
 * - Bots persist in the simulation runtime like NPCs, so replays agree.
 * - Look/appearance differences never affect gameplay state.
 */
export interface Bot {
  id: number;
  bot: true;
  kind: "ped";
  name: string;
  look: Look;
  x: number;
  y: number;
  dir: number;
  hp: number;
  maxHp: number;
  mode: "wander" | "idle" | "dig" | "flee" | "down";
  tx: number;
  ty: number;
  timer: number;
  digOnArrival: boolean;
  emoteCd: number;
  waveCd: number;
  waveT: number;
  actionT: number;
  atkCd: number;
  deadAt: number;
  robbed: boolean;
  stunUntil: number;
}

export function isBot(n: object): n is Bot {
  return (n as Partial<Bot>).bot === true;
}

/** Rookies on the block at any time. Fixed roster keeps replays identical. */
export const BOT_TARGET_COUNT = 4;

const BOT_NAMES = [
  "Rookie Ray", "Couch Kat", "Binny", "Dumpster Dee", "Alley Ash",
  "Pallet Paul", "Crate Dane", "Stoop Kid", "Gutter Gus", "Cart Shanice",
  "Porch Pam", "Curb Theo", "Milkcrate Mo", "Pigeon Pete",
];

const BOT_GREETINGS = [
  "Yo! 👋", "Sup? ✌️", "Nice kicks! 👟", "Stay up! ✊", "Block's hot today 👀", "Heard that! 👂",
];

const BOT_AMBIENT = [
  "Fresh out the bins 🗑️", "Couch's mine! 🛋️", "Cops been circling 👀",
  "Who left pizza?! 🍕", "Nice night for loot 🌙", "My corner. Respect. 🫡",
];

const d = (ax: number, ay: number, bx: number, by: number) => Math.sqrt((ax - bx) * (ax - bx) + (ay - by) * (ay - by));
const pick = <T,>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];

function freeSpot(e: Engine, x: number, y: number): boolean {
  return x > 14 && y > 14 && x < WORLD_PX - 14 && y < WORLD_PX - 14 && !collidesBuilding(e.world, x, y, 12);
}

function spawnSpot(e: Engine): { x: number; y: number } {
  for (let i = 0; i < 12; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 380 + Math.random() * 420;
    const x = Math.max(14, Math.min(WORLD_PX - 14, e.x + Math.cos(a) * r));
    const y = Math.max(14, Math.min(WORLD_PX - 14, e.y + Math.sin(a) * r));
    if (freeSpot(e, x, y) && d(x, y, e.x, e.y) > 300) return { x, y };
  }
  const here = blockOf(e.x, e.y);
  const p = randomSidewalkPoint(here.bx, here.by);
  return freeSpot(e, p.x, p.y) ? p : { x: Math.min(WORLD_PX - 14, e.x + 320), y: e.y };
}

function spawnBot(e: Engine): void {
  const used = new Set(e.bots.map((b) => b.name));
  const name = BOT_NAMES.find((n) => !used.has(n)) ?? `Rookie ${Math.floor(Math.random() * 90 + 10)}`;
  const p = spawnSpot(e);
  e.bots.push({
    id: -(e.nextId++),
    bot: true,
    kind: "ped",
    name,
    look: randomLook(undefined, () => Math.random()),
    x: p.x,
    y: p.y,
    dir: Math.random() * Math.PI * 2,
    hp: 40,
    maxHp: 40,
    mode: "idle",
    tx: p.x,
    ty: p.y,
    timer: 1 + Math.random() * 3,
    digOnArrival: false,
    emoteCd: 4 + Math.random() * 8,
    waveCd: 2,
    waveT: 0,
    actionT: 0,
    atkCd: 0,
    deadAt: 0,
    robbed: false,
    stunUntil: 0,
  });
}

/** Somewhere interesting nearby: trash to dig, dealers to loiter at, curbs to browse. */
function pickDestination(e: Engine, b: Bot): void {
  b.digOnArrival = false;
  const roll = Math.random();
  if (roll < 0.42) {
    const bins = e.world.trash.filter((t) => d(t.x, t.y, b.x, b.y) < 850);
    if (bins.length) {
      const t = pick(bins);
      b.tx = t.x;
      b.ty = t.y;
      b.mode = "wander";
      b.timer = 40;
      b.digOnArrival = true;
      return;
    }
  } else if (roll < 0.62) {
    const spots = [...e.world.dealers, ...e.curbs.filter((c) => !e.curbTaken.has(c.id))];
    const near = spots.filter((s) => d(s.x, s.y, b.x, b.y) < 900);
    if (near.length) {
      const s = pick(near);
      b.tx = s.x;
      b.ty = s.y;
      b.mode = "wander";
      b.timer = 40;
      return;
    }
  }
  const a = Math.random() * Math.PI * 2;
  const r = 180 + Math.random() * 380;
  b.tx = Math.max(14, Math.min(WORLD_PX - 14, b.x + Math.cos(a) * r));
  b.ty = Math.max(14, Math.min(WORLD_PX - 14, b.y + Math.sin(a) * r));
  b.mode = "wander";
  b.timer = 40;
}

function stepToward(e: Engine, b: Bot, speed: number, dt: number): boolean {
  const dx = b.tx - b.x;
  const dy = b.ty - b.y;
  const dist = Math.sqrt(dx * dx + dy * dy);
  if (dist < 14) return true;
  b.dir = Math.atan2(dy, dx);
  const nx = b.x + (dx / dist) * speed * dt;
  const ny = b.y + (dy / dist) * speed * dt;
  if (!collidesBuilding(e.world, nx, b.y, 9)) b.x = nx;
  else if (!collidesBuilding(e.world, b.x, ny, 9)) b.y = ny;
  else {
    b.dir += Math.PI / 2;
    b.timer = 1;
  }
  b.x = Math.max(12, Math.min(WORLD_PX - 12, b.x));
  b.y = Math.max(12, Math.min(WORLD_PX - 12, b.y));
  return false;
}

function greet(e: Engine, b: Bot): void {
  b.waveT = 1.4;
  b.waveCd = 10 + Math.random() * 8;
  e.float(pick(BOT_GREETINGS), "#ddd6fe", b.x, b.y - 18);
}

function tickBot(e: Engine, b: Bot, dt: number): void {
  b.atkCd -= dt;
  b.waveCd -= dt;
  b.emoteCd -= dt;
  if (b.waveT > 0) b.waveT = Math.max(0, b.waveT - dt);
  const pd = d(b.x, b.y, e.x, e.y);
  switch (b.mode) {
    case "down":
      b.timer -= dt;
      if (b.timer <= 0) {
        const p = spawnSpot(e);
        b.x = p.x;
        b.y = p.y;
        b.hp = b.maxHp;
        b.mode = "idle";
        b.timer = 1 + Math.random() * 3;
      }
      return;
    case "flee": {
      b.timer -= dt;
      const a = Math.atan2(b.y - e.y, b.x - e.x);
      b.dir = a;
      const nx = b.x + Math.cos(a) * 105 * dt;
      const ny = b.y + Math.sin(a) * 105 * dt;
      if (!collidesBuilding(e.world, nx, b.y, 9)) b.x = nx;
      else if (!collidesBuilding(e.world, b.x, ny, 9)) b.y = ny;
      b.x = Math.max(12, Math.min(WORLD_PX - 12, b.x));
      b.y = Math.max(12, Math.min(WORLD_PX - 12, b.y));
      if (b.timer <= 0) {
        b.mode = "wander";
        pickDestination(e, b);
      }
      return;
    }
    case "dig":
      b.actionT -= dt;
      if (pd < 70 && b.waveCd <= 0) greet(e, b);
      if (b.actionT <= 0) {
        b.mode = "idle";
        b.timer = 2 + Math.random() * 4;
      }
      return;
    case "idle":
      b.timer -= dt;
      if (pd < 75 && b.waveCd <= 0) greet(e, b);
      else if (b.emoteCd <= 0 && pd < 380) {
        e.float(pick(BOT_AMBIENT), "#e9d5ff", b.x, b.y - 18);
        b.emoteCd = 9 + Math.random() * 12;
      }
      if (b.timer <= 0) pickDestination(e, b);
      return;
    case "wander":
      if (pd < 60 && b.waveCd <= 0) {
        greet(e, b);
        return;
      }
      if (stepToward(e, b, 54, dt)) {
        if (b.digOnArrival) {
          b.digOnArrival = false;
          b.mode = "dig";
          b.actionT = 2.4 + Math.random();
        } else {
          b.mode = "idle";
          b.timer = 2 + Math.random() * 4;
        }
      }
      b.timer -= dt;
      if (b.timer <= 0) pickDestination(e, b);
      return;
  }
}

/** Keep the block held down: fixed roster, wander/dig/flee/emote life, KO respawns. */
export function updateBots(e: Engine, dt: number): void {
  while (e.bots.length < BOT_TARGET_COUNT) spawnBot(e);
  if (e.bots.length > BOT_TARGET_COUNT) e.bots.length = BOT_TARGET_COUNT;
  for (const b of e.bots) tickBot(e, b, dt);
  // Gentle separation so rookies don't stack on one tile.
  for (let i = 0; i < e.bots.length; i++) {
    for (let j = i + 1; j < e.bots.length; j++) {
      const a = e.bots[i];
      const c = e.bots[j];
      const dx = c.x - a.x;
      const dy = c.y - a.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > 0.01 && dist < 20) {
        const push = ((20 - dist) / 2) * 0.5;
        const ux = dx / dist;
        const uy = dy / dist;
        a.x -= ux * push;
        a.y -= uy * push;
        c.x += ux * push;
        c.y += uy * push;
      }
    }
  }
}
