import { gameMath as Math } from "./simulation-random";
import { BLOCK_PX, NB, TILE, blockRing, districtOfBlock, DISTRICTS, type DistrictKind } from "./world";

export type CarModelId = "sedan" | "hatch" | "sports" | "muscle" | "pickup" | "van" | "suv" | "taxi" | "police" | "beater" | "bicycle";

export interface CarModel {
  id: CarModelId;
  name: string;
  /** half length / half width in px (collision + visuals) */
  len: number;
  wid: number;
  maxSpeed: number;
  accel: number;
  grip: number;
  hp: number;
  value: number;
  alarm: number;
  hotwire: number;
  colors: string[];
}

export const CAR_MODELS: Record<CarModelId, CarModel> = {
  bicycle: { id: "bicycle", name: "Bicycle", len: 14, wid: 4, maxSpeed: 205, accel: 2.8, grip: 5.5, hp: 45, value: 100, alarm: 0, hotwire: 0, colors: ["#22c55e", "#38bdf8", "#ef4444", "#facc15"] },
  beater: { id: "beater", name: "Rusty Beater", len: 18, wid: 9.5, maxSpeed: 260, accel: 1.2, grip: 3.2, hp: 60, value: 150, alarm: 0, hotwire: 0.6, colors: ["#8b5a2b", "#6b7280", "#7c6f57", "#5f6b4e"] },
  hatch: { id: "hatch", name: "Hatchback", len: 16, wid: 9.5, maxSpeed: 320, accel: 1.7, grip: 4.2, hp: 80, value: 450, alarm: 0.2, hotwire: 0.9, colors: ["#e11d48", "#2563eb", "#facc15", "#f8fafc", "#16a34a"] },
  sedan: { id: "sedan", name: "Sedan", len: 19, wid: 10, maxSpeed: 350, accel: 1.6, grip: 4, hp: 100, value: 700, alarm: 0.3, hotwire: 1.1, colors: ["#d62828", "#003049", "#adb5bd", "#e5e5e5", "#3a3a3a", "#5a189a"] },
  taxi: { id: "taxi", name: "Taxi", len: 19, wid: 10, maxSpeed: 340, accel: 1.6, grip: 4, hp: 100, value: 500, alarm: 0.1, hotwire: 1, colors: ["#facc15"] },
  suv: { id: "suv", name: "SUV", len: 21, wid: 11, maxSpeed: 330, accel: 1.5, grip: 3.6, hp: 150, value: 1200, alarm: 0.5, hotwire: 1.4, colors: ["#111827", "#f8fafc", "#475569", "#7f1d1d"] },
  pickup: { id: "pickup", name: "Pickup Truck", len: 22, wid: 11, maxSpeed: 320, accel: 1.4, grip: 3.4, hp: 160, value: 900, alarm: 0.25, hotwire: 1.2, colors: ["#1e3a8a", "#991b1b", "#e5e7eb", "#365314", "#78350f"] },
  van: { id: "van", name: "Creeper Van", len: 22, wid: 11.5, maxSpeed: 290, accel: 1.2, grip: 3, hp: 170, value: 600, alarm: 0.15, hotwire: 1, colors: ["#f8fafc", "#a8a29e", "#1f2937"] },
  muscle: { id: "muscle", name: "Muscle Car", len: 20, wid: 10.5, maxSpeed: 430, accel: 2.2, grip: 3.8, hp: 110, value: 2200, alarm: 0.55, hotwire: 1.6, colors: ["#ea580c", "#000000", "#b91c1c", "#0ea5e9"] },
  sports: { id: "sports", name: "Sports Car", len: 19, wid: 10.5, maxSpeed: 500, accel: 2.8, grip: 5, hp: 90, value: 4500, alarm: 0.75, hotwire: 2, colors: ["#dc2626", "#facc15", "#22d3ee", "#f8fafc", "#a3e635"] },
  police: { id: "police", name: "Police Cruiser", len: 20, wid: 10.5, maxSpeed: 440, accel: 2.2, grip: 4.4, hp: 160, value: 0, alarm: 1, hotwire: 0.8, colors: ["#0b0f19"] },
};

const MODEL_POOL: Record<DistrictKind, CarModelId[]> = {
  slum: ["beater", "beater", "beater", "hatch", "van", "sedan", "pickup"],
  city: ["sedan", "sedan", "taxi", "taxi", "hatch", "suv", "van", "muscle", "sports"],
  industrial: ["pickup", "pickup", "van", "van", "beater", "sedan"],
  suburb: ["suv", "suv", "sedan", "pickup", "hatch", "van", "muscle"],
  rich: ["sports", "sports", "suv", "suv", "muscle", "sedan"],
};

export function pickModel(bx: number, by: number, rand: () => number = Math.random): CarModelId {
  const kind = DISTRICTS[districtOfBlock(Math.max(0, Math.min(NB - 1, bx)), Math.max(0, Math.min(NB - 1, by)))].kind;
  const pool = MODEL_POOL[kind];
  return pool[Math.floor(rand() * pool.length)];
}

/** Right-hand traffic lanes. heading: 0=east(+x) 1=south(+y) 2=west 3=north */
export function laneCoord(heading: number, roadIndex: number) {
  const base = roadIndex * BLOCK_PX;
  switch (heading) {
    case 0:
      return base + 48; // y
    case 2:
      return base + 16; // y
    case 1:
      return base + 16; // x
    default:
      return base + 48; // x
  }
}

export function headingAngle(h: number) {
  return (h * Math.PI) / 2;
}

const ROAD = TILE * 2;

export function onRoad(x: number, y: number) {
  const lx = ((x % BLOCK_PX) + BLOCK_PX) % BLOCK_PX;
  const ly = ((y % BLOCK_PX) + BLOCK_PX) % BLOCK_PX;
  return lx < ROAD || ly < ROAD;
}

export interface TrafficState {
  heading: number;
  x: number;
  y: number;
  lastNode: string;
  pending: { h: number; at: number } | null;
}

/**
 * Advance lane-following traffic logic: decides turns at intersections and
 * applies them when the car reaches the target lane.
 */
export function trafficStep(t: TrafficState, rand: () => number = Math.random) {
  const B = BLOCK_PX;
  const h = t.heading;
  const horiz = h === 0 || h === 2;
  const along = horiz ? t.x : t.y;
  const k = Math.floor(along / B);
  const inSquare = along - k * B < ROAD && along - k * B >= 0;
  const perpIndex = Math.round(((horiz ? t.y : t.x) - 32) / B);
  if (inSquare) {
    const key = `${k}:${perpIndex}:${horiz ? "h" : "v"}`;
    if (key !== t.lastNode && !t.pending) {
      t.lastNode = key;
      const ix = horiz ? k : perpIndex;
      const iy = horiz ? perpIndex : k;
      const allowed = (nh: number) =>
        nh === 0 ? ix < NB : nh === 2 ? ix > 0 : nh === 1 ? iy < NB : iy > 0;
      const straight = h;
      const right = (h + 1) % 4;
      const left = (h + 3) % 4;
      const opts: number[] = [];
      if (allowed(straight)) opts.push(straight, straight, straight);
      if (allowed(right)) opts.push(right, right);
      if (allowed(left)) opts.push(left);
      if (!opts.length) opts.push((h + 2) % 4);
      const nh = opts[Math.floor(rand() * opts.length)];
      if (nh !== h) {
        // the new lane's coordinate along our current axis
        const at = laneCoord(nh, horiz ? ix : iy);
        t.pending = { h: nh, at };
      }
    }
  }
  if (t.pending) {
    const p = t.pending;
    const reached =
      h === 0 ? t.x >= p.at : h === 2 ? t.x <= p.at : h === 1 ? t.y >= p.at : t.y <= p.at;
    if (reached) {
      if (horiz) t.x = p.at;
      else t.y = p.at;
      t.heading = p.h;
      t.pending = null;
    }
  }
}

/** Random lane spawn near a block, heading consistent with lane. */
export function randomLaneSpawn(bx: number, by: number, rand: () => number = Math.random) {
  const h = Math.floor(rand() * 4);
  const horiz = h === 0 || h === 2;
  const roadIdx = horiz ? Math.max(0, Math.min(NB, by + (rand() < 0.5 ? 0 : 1))) : Math.max(0, Math.min(NB, bx + (rand() < 0.5 ? 0 : 1)));
  const seg = horiz ? Math.max(0, Math.min(NB - 1, bx)) : Math.max(0, Math.min(NB - 1, by));
  const along = seg * BLOCK_PX + ROAD + 20 + rand() * (BLOCK_PX - ROAD - 40);
  const perp = laneCoord(h, roadIdx);
  return { heading: h, x: horiz ? along : perp, y: horiz ? perp : along };
}

/** Parallel parking spot on a block's curb (sidewalk edge). */
export function randomParkingSpot(bx: number, by: number, rand: () => number = Math.random) {
  const ring = blockRing(bx, by);
  const side = Math.floor(rand() * 4);
  const t = 50 + rand() * (ring.s - 100);
  const off = 15;
  if (side === 0) return { x: ring.x + t, y: ring.y + off, angle: 0 };
  if (side === 1) return { x: ring.x + t, y: ring.y + ring.s - off, angle: Math.PI };
  if (side === 2) return { x: ring.x + off, y: ring.y + t, angle: Math.PI / 2 };
  return { x: ring.x + ring.s - off, y: ring.y + t, angle: -Math.PI / 2 };
}
