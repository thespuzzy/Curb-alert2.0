import { gameMath as Math } from "./simulation-random";
import { BIN_RETENTION } from "./balance";
export type DistrictId = "downtown" | "skidrow" | "eastside" | "industrial" | "uptown" | "pinewood" | "maple";
export type DistrictKind = "city" | "slum" | "industrial" | "rich" | "suburb";

export const DISTRICTS: Record<DistrictId, { name: string; kind: DistrictKind; ground: string; map: string }> = {
  downtown: { name: "Downtown", kind: "city", ground: "#8a8f98", map: "#6b7280" },
  skidrow: { name: "Skid Row", kind: "slum", ground: "#7a6e5d", map: "#78573a" },
  eastside: { name: "Eastside", kind: "city", ground: "#8c8478", map: "#9a6b4f" },
  industrial: { name: "Industrial Zone", kind: "industrial", ground: "#6f7470", map: "#4b5563" },
  uptown: { name: "Uptown Estates", kind: "rich", ground: "#4f9a4a", map: "#2f855a" },
  pinewood: { name: "Pinewood Suburbs", kind: "suburb", ground: "#5d9b52", map: "#48a14d" },
  maple: { name: "Maple Heights", kind: "suburb", ground: "#68a457", map: "#65a30d" },
};

export const TILE = 32;
export const BT = 12; // tiles per block (2 road + 10 block)
export const NB = 13; // blocks per axis
export const BLOCK_PX = BT * TILE; // 384
export const WORLD_PX = (NB * BT + 2) * TILE; // 5056

export type BuildingKind =
  | "house"
  | "mansion"
  | "traphouse"
  | "apartment"
  | "store"
  | "gunshop"
  | "mechanic"
  | "office"
  | "pawn"
  | "warehouse"
  | "hospital"
  | "police"
  | "hotdog";

export interface Building {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  bx: number;
  by: number;
  district: DistrictId;
  kind: BuildingKind;
  name: string;
  price: number;
  color: string;
  doorX: number;
  doorY: number;
  doorSide: "top" | "bottom";
  purchasable: boolean;
}

export interface TrashBin {
  id: number;
  x: number;
  y: number;
  kind: "can" | "dumpster";
}

/** Save identity: array IDs can change when bin population changes. */
export function trashBinKey(bin: Pick<TrashBin, "x" | "y" | "kind">): string {
  return `${bin.kind}:${bin.x}:${bin.y}`;
}

export interface Dealer {
  id: string;
  name: string;
  x: number;
  y: number;
  district: DistrictId;
  price: number;
}

export interface World {
  buildings: Building[];
  trash: TrashBin[];
  dealers: Dealer[];
  spawn: { x: number; y: number };
  /** Casper's Hot Dogs — everyone's starting home */
  home: Building;
  homeDumpster: TrashBin;
  hospital: Building;
  police: Building;
  blockIndex: Map<string, Building[]>;
}

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function districtOfBlock(bx: number, by: number): DistrictId {
  if (bx >= 4 && bx <= 8 && by >= 4 && by <= 8) return "downtown";
  if (by < 4) return bx < 6 ? "uptown" : "industrial";
  if (by > 8) return bx < 7 ? "pinewood" : "maple";
  return bx < 4 ? "skidrow" : "eastside";
}

export function blockOf(x: number, y: number) {
  return {
    bx: Math.max(0, Math.min(NB - 1, Math.floor(x / BLOCK_PX))),
    by: Math.max(0, Math.min(NB - 1, Math.floor(y / BLOCK_PX))),
  };
}

export function districtAt(x: number, y: number): DistrictId {
  const { bx, by } = blockOf(x, y);
  return districtOfBlock(bx, by);
}

/** Pixel rect of the sidewalk ring for a block (outer bounds). */
export function blockRing(bx: number, by: number) {
  return { x: (bx * BT + 2) * TILE, y: (by * BT + 2) * TILE, s: 10 * TILE };
}

const STREETS = ["Maple", "Oak", "Pine", "Elm", "Cedar", "Birch", "Willow", "Spruce", "Ash", "Walnut", "Cherry", "Hickory", "Aspen"];
const STORES = ["Quik Mart", "Dollar Dump", "Vape Haven", "Liquor Barn", "Pho King", "Taco Shack", "Laundromat", "Smoke Shop", "Wig Outlet", "Payday Loans", "Pizza Pit", "Thrift Town"];
const OFFICES = ["Synergy Tower", "Blandcorp HQ", "Crypto Plaza", "Lawyer Towers", "Insurance Co", "Bank of Bucks"];
const HOUSE_COLORS = ["#e9d8a6", "#f4a261", "#a8dadc", "#cdb4db", "#ffc8dd", "#bde0fe", "#e5e5e5", "#d4a373"];
const RICH_COLORS = ["#fefae0", "#f1faee", "#e0e1dd", "#faedcd"];
const CITY_COLORS = ["#6c757d", "#495057", "#7f5539", "#5e548e", "#3d5a80", "#6d6875"];

const DEALER_SPOTS: { id: string; name: string; bx: number; by: number }[] = [
  { id: "spooky", name: "Scott", bx: 1, by: 5 },
  { id: "bigdee", name: "Mustang Mike", bx: 2, by: 7 },
  { id: "tweety", name: "Remy", bx: 5, by: 6 },
  { id: "mama", name: "Mama Crank", bx: 10, by: 5 },
  { id: "ghost", name: "Ghost", bx: 9, by: 1 },
  { id: "chad", name: "Preppy Chad", bx: 3, by: 1 },
  { id: "mike", name: "Soccer Coach Mike", bx: 2, by: 10 },
  { id: "gary", name: "Gary From the HOA", bx: 10, by: 11 },
  { id: "rusty", name: "Rusty", bx: 12, by: 2 },
  { id: "deuce", name: "Deuce", bx: 7, by: 8 },
];

const PAWN_BLOCKS = new Set(["2,6", "6,5", "10,7", "1,4", "11,5", "7,7"]);
/** Dedicated gun shops with their own storefronts, so firepower has a home. */
const GUNSHOP_BLOCKS = new Set(["8,2", "3,9", "12,9"]);
const MECHANIC_BLOCKS = new Set(["4,3", "9,2", "5,11"]);
const MECHANIC_NAMES = ["Grease Monkey Garage", "Turbo Tony's", "Piston Pete's Auto", "Curb Alert Customs"];
const GUNSHOP_NAMES = ["Locked & Loaded Gun Shop", "Liberty Arms", "Bulletproof Bob's", "Iron Alley Armory"];
/**
 * Names for shop types added after launch must not consume the world RNG:
 * doing so would shift every later building's layout, price and identity and
 * break saved property ownership. Derive the name from the block instead.
 */
const blockPick = <T,>(names: readonly T[], bx: number, by: number): T => names[(bx * 7 + by * 13) % names.length];

let cached: World | null = null;

export function getWorld(): World {
  if (cached) return cached;
  const r = rng(1337);
  const pick = <T,>(arr: T[]) => arr[Math.floor(r() * arr.length)];
  const buildings: Building[] = [];
  const trash: TrashBin[] = [];
  let hospital: Building | null = null;
  let home: Building | null = null;
  let homeDumpster: TrashBin | null = null;
  let police: Building | null = null;
  let id = 0;
  let tid = 0;
  let houseNo = 100;

  const add = (b: Omit<Building, "id" | "doorX" | "doorY">) => {
    const doorX = b.x + b.w / 2;
    const doorY = b.doorSide === "top" ? b.y - 6 : b.y + b.h + 6;
    const full: Building = { ...b, id: id++, doorX, doorY };
    buildings.push(full);
    return full;
  };

  for (let by = 0; by < NB; by++) {
    for (let bx = 0; bx < NB; bx++) {
      const district = districtOfBlock(bx, by);
      const kind = DISTRICTS[district].kind;
      const lx = (bx * BT + 3) * TILE;
      const ly = (by * BT + 3) * TILE;
      const L = 8 * TILE;
      const street = STREETS[(bx + by * 3) % STREETS.length];
      const key = `${bx},${by}`;
      const blockStart = buildings.length;

      if (bx === 1 && by === 6) {
        const hy = ly + L - 14 - 92;
        home = add({ x: lx + 40, y: hy, w: 176, h: 92, bx, by, district, kind: "hotdog", name: "Casper's Hot Dogs", price: 0, color: "#fef3c7", doorSide: "bottom", purchasable: false });
        // dumpster out back (behind Casper's)
        homeDumpster = { id: tid++, x: lx + 150, y: hy - 26, kind: "dumpster" };
        trash.push(homeDumpster);
        trash.push({ id: tid++, x: lx + 104, y: hy - 22, kind: "can" });
        // a neighbor trap house across the back lot
        add({ x: lx + 150, y: ly + 14, w: 84, h: 62, bx, by, district, kind: "traphouse", name: `Trap House #${houseNo++}`, price: 3000, color: "#7c6a58", doorSide: "top", purchasable: true });
      } else if (bx === 4 && by === 4) {
        hospital = add({ x: lx + 12, y: ly + 12, w: L - 24, h: L - 24, bx, by, district, kind: "hospital", name: "St. Mercy Hospital", price: 900000, color: "#f8f9fa", doorSide: "bottom", purchasable: true });
      } else if (bx === 8 && by === 8) {
        police = add({ x: lx + 12, y: ly + 12, w: L - 24, h: L - 24, bx, by, district, kind: "police", name: "Police HQ", price: 0, color: "#1d3557", doorSide: "bottom", purchasable: false });
      } else if (kind === "suburb" || kind === "slum") {
        const slum = kind === "slum";
        for (let qy = 0; qy < 2; qy++) {
          for (let qx = 0; qx < 2; qx++) {
            if (slum && r() < 0.15) continue; // vacant lot
            const w = slum ? 70 + r() * 20 : 84 + r() * 20;
            const h = slum ? 60 + r() * 14 : 66 + r() * 16;
            const x = lx + qx * 128 + (128 - w) / 2;
            const y = qy === 0 ? ly + 14 : ly + L - 14 - h;
            const no = houseNo++;
            const price = slum ? Math.round(2500 + r() * 2500) : Math.round(14000 + r() * 22000);
            add({
              x, y, w, h, bx, by, district,
              kind: slum ? "traphouse" : "house",
              name: slum ? `Trap House #${no}` : `${no} ${street} ${pick(["Ct", "Ln", "Dr", "Way"])}`,
              price: Math.round(price / 100) * 100,
              color: slum ? pick(["#8d7966", "#6b5b4b", "#a68a64", "#7c6a58"]) : pick(HOUSE_COLORS),
              doorSide: qy === 0 ? "top" : "bottom",
              purchasable: true,
            });
          }
        }
      } else if (kind === "rich") {
        if (r() < 0.35) {
          add({ x: lx + 24, y: ly + 30, w: L - 48, h: L - 70, bx, by, district, kind: "mansion", name: `The ${street} Estate`, price: Math.round((180000 + r() * 120000) / 1000) * 1000, color: pick(RICH_COLORS), doorSide: "bottom", purchasable: true });
        } else {
          for (let i = 0; i < 2; i++) {
            add({ x: lx + 14 + i * 128, y: ly + 34, w: 100, h: 170, bx, by, district, kind: "mansion", name: `${houseNo++} ${street} Blvd`, price: Math.round((70000 + r() * 70000) / 1000) * 1000, color: pick(RICH_COLORS), doorSide: "bottom", purchasable: true });
          }
        }
      } else if (kind === "industrial") {
        if (r() < 0.5) {
          add({ x: lx + 14, y: ly + 14, w: L - 28, h: L - 28, bx, by, district, kind: "warehouse", name: `Warehouse ${bx}${by}`, price: Math.round((40000 + r() * 30000) / 1000) * 1000, color: pick(["#5c677d", "#7d8597", "#4a4e69", "#6c584c"]), doorSide: "bottom", purchasable: true });
        } else {
          for (let i = 0; i < 2; i++) {
            add({ x: lx + 10 + i * 128, y: ly + 16, w: 108, h: L - 32, bx, by, district, kind: "warehouse", name: `Unit ${bx}${by}-${i + 1}`, price: Math.round((22000 + r() * 18000) / 1000) * 1000, color: pick(["#5c677d", "#7d8597", "#4a4e69", "#6c584c"]), doorSide: "bottom", purchasable: true });
          }
        }
      } else {
        // city
        const isDown = district === "downtown";
        const kindPick = (): BuildingKind => {
          const k = r();
          if (isDown) return k < 0.4 ? "office" : k < 0.75 ? "store" : "apartment";
          return k < 0.5 ? "apartment" : "store";
        };
        const nameFor = (k: BuildingKind) =>
          k === "office" ? pick(OFFICES) : k === "store" ? pick(STORES) : `${street} ${pick(["Apartments", "Lofts", "Flats", "Towers"])}`;
        const priceFor = (k: BuildingKind) =>
          Math.round(((k === "office" ? 150000 : k === "apartment" ? 60000 : 35000) * (0.8 + r() * 0.5)) / 1000) * 1000;
        if (r() < 0.4) {
          const k = kindPick();
          add({ x: lx + 12, y: ly + 12, w: L - 24, h: L - 24, bx, by, district, kind: k, name: nameFor(k), price: priceFor(k), color: pick(CITY_COLORS), doorSide: "bottom", purchasable: true });
        } else {
          for (let i = 0; i < 2; i++) {
            const k = kindPick();
            add({ x: lx + 12, y: i === 0 ? ly + 10 : ly + L - 10 - 104, w: L - 24, h: 104, bx, by, district, kind: k, name: nameFor(k), price: priceFor(k), color: pick(CITY_COLORS), doorSide: i === 0 ? "top" : "bottom", purchasable: true });
          }
        }
      }

      if (GUNSHOP_BLOCKS.has(key) && buildings.length > blockStart) {
        const g = buildings[blockStart];
        g.kind = "gunshop";
        g.name = blockPick(GUNSHOP_NAMES, bx, by);
        g.color = "#874b24";
        g.price = 38000;
      }

      if (MECHANIC_BLOCKS.has(key) && buildings.length > blockStart) {
        const m = buildings[blockStart];
        m.kind = "mechanic";
        m.name = blockPick(MECHANIC_NAMES, bx, by);
        m.color = "#2f6f8f";
        m.price = 42000;
      }

      if (PAWN_BLOCKS.has(key) && buildings.length > blockStart) {
        const b = buildings[blockStart];
        b.kind = "pawn";
        b.name = pick(["Cash 4 Junk Pawn & Chop", "Honest Abe's Pawn & Chop", "No Questions Pawn & Chop", "Gold & Guns Pawn & Chop"]);
        b.color = "#bc6c25";
        b.price = 45000;
      }

      // trash bins along the sidewalk ring
      const ring = blockRing(bx, by);
      const chance = kind === "suburb" || kind === "rich" ? 0.4 : 0.32;
      for (let s = 48; s < ring.s - 32; s += 56) {
        const spots: [number, number][] = [
          [ring.x + s, ring.y + 10],
          [ring.x + s, ring.y + ring.s - 10],
          [ring.x + 10, ring.y + s],
          [ring.x + ring.s - 10, ring.y + s],
        ];
        for (const [x, y] of spots) {
          if (r() < chance) {
            const dumpster = (kind === "city" || kind === "industrial" || kind === "slum") && r() < 0.35;
            trash.push({ id: tid++, x, y, kind: dumpster ? "dumpster" : "can" });
          }
        }
      }
    }
  }

  const dealers: Dealer[] = DEALER_SPOTS.map((d) => {
    const ring = blockRing(d.bx, d.by);
    const district = districtOfBlock(d.bx, d.by);
    const kind = DISTRICTS[district].kind;
    const price = kind === "slum" ? 20 : kind === "city" ? 28 : kind === "industrial" ? 24 : kind === "rich" ? 55 : 40;
    return { id: d.id, name: d.name, x: ring.x + 16, y: ring.y + 16, district, price };
  });

  const blockIndex = new Map<string, Building[]>();
  for (const b of buildings) {
    const k = `${b.bx},${b.by}`;
    const list = blockIndex.get(k) ?? [];
    list.push(b);
    blockIndex.set(k, list);
  }

  const spawnRing = blockRing(1, 6);
  // Thin after generation: consuming different random numbers inside the block
  // loop would move buildings and invalidate existing property identities.
  const binRandom = rng(87631);
  const retained = trash.filter(bin => {
    const keep = binRandom() < BIN_RETENTION;
    return bin === homeDumpster || bin.id === homeDumpster!.id + 1 || keep;
  });
  retained.forEach((bin, id) => { bin.id = id; });
  trash.splice(0, trash.length, ...retained);
  cached = {
    buildings,
    trash,
    dealers,
    spawn: { x: home!.doorX, y: spawnRing.y + spawnRing.s - 16 },
    home: home!,
    homeDumpster: homeDumpster!,
    hospital: hospital!,
    police: police!,
    blockIndex,
  };
  return cached;
}

/** Private, self-contained training yard. Coordinates are only meaningful in this world. */
export const TRAINING_BOUNDS = { minX: 5 * BLOCK_PX + 30, maxX: 8 * BLOCK_PX - 30, minY: 5 * BLOCK_PX + 30, maxY: 8 * BLOCK_PX - 30 };
let trainingWorld: World | null = null;
export function getTrainingWorld(): World {
  if (trainingWorld) return trainingWorld;
  const city = getWorld();
  const dx = 5 * BLOCK_PX;
  const home: Building = { ...city.home, id: 0, x: city.home.x + dx, doorX: city.home.doorX + dx, bx: city.home.bx + 5, name: "Training Center", purchasable: false };
  const homeDumpster: TrashBin = { ...city.homeDumpster, id: 0, x: city.homeDumpster.x + dx };
  const practiceCan: TrashBin = { ...city.trash.find(b => b.id === city.homeDumpster.id + 1)!, id: 1, x: city.homeDumpster.x + dx - 46, y: city.homeDumpster.y + 4, kind: "can" };
  trainingWorld = {
    buildings: [home], trash: [homeDumpster, practiceCan], dealers: [], home, homeDumpster,
    hospital: home, police: home,
    spawn: { x: city.spawn.x + dx, y: city.spawn.y },
    blockIndex: new Map([[`${home.bx},${home.by}`, [home]]]),
  };
  return trainingWorld;
}

export function collidesBuilding(world: World, x: number, y: number, rad: number): Building | null {
  const { bx, by } = blockOf(x, y);
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const list = world.blockIndex.get(`${bx + dx},${by + dy}`);
      if (!list) continue;
      for (const b of list) {
        const cx = Math.max(b.x, Math.min(x, b.x + b.w));
        const cy = Math.max(b.y, Math.min(y, b.y + b.h));
        const ddx = x - cx;
        const ddy = y - cy;
        if (ddx * ddx + ddy * ddy < rad * rad) return b;
      }
    }
  }
  return null;
}

/** Random point on a sidewalk ring of a block. */
export function randomSidewalkPoint(bx: number, by: number, rand: () => number = Math.random) {
  const ring = blockRing(bx, by);
  const side = Math.floor(rand() * 4);
  const t = 16 + rand() * (ring.s - 32);
  if (side === 0) return { x: ring.x + t, y: ring.y + 14 };
  if (side === 1) return { x: ring.x + t, y: ring.y + ring.s - 14 };
  if (side === 2) return { x: ring.x + 14, y: ring.y + t };
  return { x: ring.x + ring.s - 14, y: ring.y + t };
}

/** Random point on a road near a block. */
export function randomRoadPoint(bx: number, by: number, rand: () => number = Math.random) {
  const baseX = bx * BLOCK_PX;
  const baseY = by * BLOCK_PX;
  if (rand() < 0.5) {
    return { x: baseX + TILE * 2 + rand() * (BLOCK_PX - TILE * 2), y: baseY + TILE * (rand() < 0.5 ? 0.5 : 1.5) };
  }
  return { x: baseX + TILE * (rand() < 0.5 ? 0.5 : 1.5), y: baseY + TILE * 2 + rand() * (BLOCK_PX - TILE * 2) };
}
