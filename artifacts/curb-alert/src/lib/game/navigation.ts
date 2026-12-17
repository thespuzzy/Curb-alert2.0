import { BLOCK_PX, TILE, WORLD_PX, blockOf, collidesBuilding, type World } from "./world";

export interface MapPoint { x: number; y: number }
export interface StreetRoute {
  points: MapPoint[];
  distance: number;
}

const CELL = TILE / 2;
const SIDE = Math.ceil(WORLD_PX / CELL);
const COUNT = SIDE * SIDE;
const CENTER = CELL / 2;

/** Small binary heap keeps route searches practical on mobile devices. */
class Frontier {
  private items: { id: number; priority: number }[] = [];
  get length() { return this.items.length; }
  push(id: number, priority: number) {
    const item = { id, priority };
    let i = this.items.length;
    this.items.push(item);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.items[parent].priority <= priority) break;
      this.items[i] = this.items[parent];
      i = parent;
    }
    this.items[i] = item;
  }
  pop() {
    const first = this.items[0];
    const last = this.items.pop()!;
    if (this.items.length) {
      let i = 0;
      while (i * 2 + 1 < this.items.length) {
        let child = i * 2 + 1;
        if (child + 1 < this.items.length && this.items[child + 1].priority < this.items[child].priority) child++;
        if (last.priority <= this.items[child].priority) break;
        this.items[i] = this.items[child];
        i = child;
      }
      this.items[i] = last;
    }
    return first.id;
  }
}

function point(id: number): MapPoint {
  return { x: (id % SIDE) * CELL + CENTER, y: Math.floor(id / SIDE) * CELL + CENTER };
}

/** Static collision clearance is shared by repeated route searches in one world. */
const grids = new WeakMap<World, Uint8Array>();
function collisionGrid(world: World) {
  let grid = grids.get(world);
  if (!grid) {
    grid = new Uint8Array(COUNT);
    for (let id = 0; id < COUNT; id++) {
      const p = point(id);
      grid[id] = p.x >= 12 && p.y >= 12 && p.x <= WORLD_PX - 12 && p.y <= WORLD_PX - 12 &&
        !collidesBuilding(world, p.x, p.y, 12) ? 1 : 0;
    }
    grids.set(world, grid);
  }
  return grid;
}

function segmentClear(world: World, a: MapPoint, b: MapPoint, allowed: (p: MapPoint) => boolean) {
  const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 6));
  for (let i = 0; i <= steps; i++) {
    const p = { x: a.x + (b.x - a.x) * i / steps, y: a.y + (b.y - a.y) * i / steps };
    if (!allowed(p) || collidesBuilding(world, p.x, p.y, 10)) return false;
  }
  return true;
}

/** Shortest distance on the clear street grid, plus access paths in the endpoint blocks.
 * No synthetic traffic estimates: parked/moving cars are not treated as permanent obstacles.
 */
export function findStreetRoute(world: World, start: MapPoint, goal: MapPoint): StreetRoute | null {
  const grid = collisionGrid(world);
  const sourceBlock = blockOf(start.x, start.y);
  const goalBlock = blockOf(goal.x, goal.y);
  const allowed = (p: MapPoint) => {
    if (p.x < 10 || p.y < 10 || p.x > WORLD_PX - 10 || p.y > WORLD_PX - 10) return false;
    const b = blockOf(p.x, p.y);
    const localX = p.x % BLOCK_PX;
    const localY = p.y % BLOCK_PX;
    // Streets and their edge sidewalks remain connected across all districts.
    return localX < 2 * TILE + 12 || localY < 2 * TILE + 12 ||
      localX > BLOCK_PX - 12 || localY > BLOCK_PX - 12 ||
      (b.bx === sourceBlock.bx && b.by === sourceBlock.by) ||
      (b.bx === goalBlock.bx && b.by === goalBlock.by);
  };
  const walkable = (id: number) => id >= 0 && id < COUNT && grid[id] === 1 && allowed(point(id));
  const nearest = (p: MapPoint) => {
    const cx = Math.floor(p.x / CELL), cy = Math.floor(p.y / CELL);
    let best = -1, distance = Infinity;
    for (let y = cy - 4; y <= cy + 4; y++) for (let x = cx - 4; x <= cx + 4; x++) {
      if (x < 0 || y < 0 || x >= SIDE || y >= SIDE) continue;
      const id = y * SIDE + x;
      if (!walkable(id)) continue;
      const q = point(id), d = Math.hypot(p.x - q.x, p.y - q.y);
      if (d < distance && segmentClear(world, p, q, allowed)) { best = id; distance = d; }
    }
    return best;
  };
  const from = nearest(start), to = nearest(goal);
  if (from < 0 || to < 0) return null;
  const scores = new Float64Array(COUNT).fill(Infinity);
  const parents = new Int32Array(COUNT).fill(-1);
  const closed = new Uint8Array(COUNT);
  const end = point(to);
  const heuristic = (id: number) => {
    const p = point(id);
    return Math.hypot(p.x - end.x, p.y - end.y);
  };
  const open = new Frontier();
  scores[from] = 0;
  open.push(from, heuristic(from));
  while (open.length) {
    const current = open.pop();
    if (closed[current]) continue;
    if (current === to) {
      const ids = [to];
      while (ids[ids.length - 1] !== from) ids.push(parents[ids[ids.length - 1]]);
      const raw = [start, ...ids.reverse().map(point), goal];
      const points = [raw[0]];
      // Remove straight grid steps without taking shortcuts through other blocks.
      let i = 0;
      while (i < raw.length - 1) {
        let next = Math.min(raw.length - 1, i + 32);
        while (next > i + 1 && !segmentClear(world, raw[i], raw[next], allowed)) next--;
        points.push(raw[next]);
        i = next;
      }
      return { points, distance: points.slice(1).reduce((sum, p, i) =>
        sum + Math.hypot(p.x - points[i].x, p.y - points[i].y), 0) };
    }
    closed[current] = 1;
    const x = current % SIDE, y = Math.floor(current / SIDE);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if ((!dx && !dy) || x + dx < 0 || x + dx >= SIDE || y + dy < 0 || y + dy >= SIDE) continue;
      const next = current + dy * SIDE + dx;
      if (closed[next] || !walkable(next)) continue;
      // Do not clip building corners on diagonal steps.
      if (dx && dy && (!walkable(current + dx) || !walkable(current + dy * SIDE))) continue;
      const cost = scores[current] + CELL * (dx && dy ? Math.SQRT2 : 1);
      if (cost < scores[next]) {
        scores[next] = cost;
        parents[next] = current;
        open.push(next, cost + heuristic(next));
      }
    }
  }
  return null;
}

export class HomeNavigation {
  label = "Home";
  destination: MapPoint | null = null;
  private arrivalRadius = 30;
  active = false;
  arrived = false;
  route: StreetRoute | null = null;
  revision = 0;
  private nextUpdate = 0;
  private last: MapPoint = { x: Infinity, y: Infinity };

  start(world: World, position: MapPoint, destination?: MapPoint, label = "Home", arrivalRadius = 30) {
    this.destination = destination ?? null;
    this.label = label;
    this.arrivalRadius = arrivalRadius;
    this.active = true;
    this.arrived = false;
    this.nextUpdate = 0;
    this.last = { x: Infinity, y: Infinity };
    this.update(world, position, 0);
    return this.arrived || this.route !== null;
  }
  cancel() {
    this.active = false;
    this.route = null;
    this.revision++;
  }
  update(world: World, position: MapPoint, time: number) {
    if (!this.active) return;
    const door = this.destination ?? { x: world.home.doorX, y: world.home.doorY };
    // World doors sit only six units outside the wall; stand clear of collision.
    const home = this.destination ?? { x: door.x, y: door.y + (world.home.doorSide === "bottom" ? 12 : -12) };
    if (Math.hypot(position.x - door.x, position.y - door.y) < this.arrivalRadius) {
      this.arrived = true;
      this.cancel();
      return;
    }
    if (time < this.nextUpdate || Math.hypot(position.x - this.last.x, position.y - this.last.y) < 20) return;
    this.route = findStreetRoute(world, position, home);
    this.last = { ...position };
    this.nextUpdate = time + 1;
    this.revision++;
  }
}
