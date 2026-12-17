import type { Building, BuildingKind } from "./world";
import { gameMath as Math, gameNow } from "./simulation-random";

export type LootKey = string; // ITEMS key, or special: "cash" | "meth" | "narcan"

export interface LootSpot {
  id: number;
  key: LootKey;
  qty: number;
  x: number; // % of scene width
  y: number; // % of scene height
  taken: boolean;
}

export interface Heist {
  building: Building;
  scene: string;
  title: string;
  loot: LootSpot[];
  timeLimit: number;
  alarm: boolean;
  startedAt: number;
  playerX?: number;
  playerY?: number;
  lastMoveAt?: number;
}

export const SCENE_FOR: Record<BuildingKind, string> = {
  house: "house",
  mansion: "mansion",
  traphouse: "traphouse",
  apartment: "apartment",
  store: "store",
  gunshop: "store",
  mechanic: "store",
  pawn: "store",
  hospital: "store",
  office: "office",
  warehouse: "warehouse",
  police: "office",
  hotdog: "home",
};

type Entry = [LootKey, number, number?, number?]; // key, weight, minQty, maxQty

const TABLES: Record<string, Entry[]> = {
  house: [
    ["tv", 4], ["laptop", 4], ["jewelry", 3], ["console", 2], ["speaker", 3], ["tablet", 3], ["microwave", 2], ["silverware", 2],
    ["toys", 2], ["piggybank", 2], ["golfclubs", 1], ["guitar", 1], ["perfume", 2], ["pills", 1], ["cash", 3, 30, 180], ["lamp", 1], ["toaster", 1],
  ],
  mansion: [
    ["painting", 4], ["vase", 3], ["watch", 4], ["jewelry", 4], ["goldchain", 3], ["silverware", 3], ["golfclubs", 2], ["laptop", 3], ["drone", 2],
    ["tv", 2], ["perfume", 2], ["espresso", 2], ["cash", 4, 200, 900], ["pills", 1],
  ],
  traphouse: [
    ["meth", 5, 1, 3], ["cash", 4, 10, 90], ["phone", 3], ["copper", 3, 1, 3], ["xbox", 2], ["speaker", 2], ["bikeparts", 2], ["cans", 2, 1, 3],
    ["shoes", 1], ["smokes", 2], ["pills", 1],
  ],
  apartment: [
    ["console", 3], ["laptop", 3], ["monitor", 3], ["sneakers", 3], ["guitar", 2], ["speaker", 3], ["tablet", 2], ["drone", 1], ["tv", 2],
    ["perfume", 2], ["cash", 3, 20, 160], ["energy", 2], ["harddrive", 1],
  ],
  store: [
    ["cash", 6, 80, 380], ["smokes", 5], ["lotto", 4], ["energy", 4], ["phone", 2], ["perfume", 2], ["pills", 2], ["watch", 1], ["jewelry", 1],
    ["narcan", 2, 1, 2],
  ],
  warehouse: [
    ["spool", 4], ["copper", 4, 2, 5], ["powertools", 4], ["generator", 2], ["speaker", 2], ["monitor", 2], ["printer", 2], ["cash", 2, 40, 140],
    ["bikeparts", 2],
  ],
  office: [
    ["laptop", 5], ["monitor", 4], ["harddrive", 3], ["espresso", 2], ["printer", 2], ["tablet", 3], ["phone", 2], ["cash", 3, 40, 220],
    ["watch", 1], ["chair", 2],
  ],
};

const SPOTS: [number, number][] = [
  [12, 58], [26, 70], [40, 60], [54, 72], [68, 60], [84, 70], [20, 46], [78, 45], [47, 44], [62, 50], [34, 48], [90, 56], [44, 76], [62, 77], [10, 72],
];

export function rollHeist(b: Building, opts: { alarm: boolean; timeLimit: number }): Heist {
  const scene = SCENE_FOR[b.kind];
  const table = TABLES[scene] ?? TABLES.house;
  const count = b.kind === "mansion" ? 9 : b.kind === "traphouse" ? 6 : 7 + Math.floor(Math.random() * 2);
  const spots = [...SPOTS].sort(() => Math.random() - 0.5).slice(0, count);
  const total = table.reduce((a, e) => a + e[1], 0);
  const loot: LootSpot[] = spots.map(([x, y], i) => {
    let roll = Math.random() * total;
    let e = table[0];
    for (const t of table) {
      roll -= t[1];
      if (roll <= 0) {
        e = t;
        break;
      }
    }
    const [key, , lo = 1, hi = lo] = e;
    const qty = lo + Math.floor(Math.random() * (hi - lo + 1));
    return { id: i, key, qty, x, y, taken: false };
  });
  return {
    building: b,
    scene,
    title: b.name,
    loot,
    timeLimit: opts.timeLimit,
    alarm: opts.alarm,
    startedAt: gameNow(),
    playerX: 50, playerY: 84, lastMoveAt: gameNow(),
  };
}

export function breakInTime(kind: BuildingKind) {
  switch (kind) {
    case "traphouse":
      return 1.6;
    case "house":
      return 2.6;
    case "apartment":
      return 3;
    case "mansion":
      return 4.2;
    case "warehouse":
      return 3.2;
    case "office":
    case "pawn":
    case "hospital":
      return 3.8;
    default:
      return 3;
  }
}

export function alarmChance(kind: BuildingKind) {
  switch (kind) {
    case "mansion":
      return 0.6;
    case "store":
    case "pawn":
    case "hospital":
    case "office":
      return 0.5;
    case "traphouse":
      return 0.05;
    default:
      return 0.3;
  }
}
