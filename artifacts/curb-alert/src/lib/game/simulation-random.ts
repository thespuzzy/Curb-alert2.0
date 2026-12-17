// Synchronous, module-local random context. Never patch global Math.random:
// unrelated requests/rendering must not consume a player's random stream.
let source: (() => number) | undefined;
let clock: number | undefined;
export function inSimulation<T>(random: () => number, now: number, work: () => T): T {
  const previous = source, previousClock = clock;
  source = random;
  clock = now;
  try { return work(); } finally { source = previous; clock = previousClock; }
}
export const gameMath: Math = Object.create(Math);
gameMath.random = () => source ? source() : Math.random();
export const gameNow = () => clock ?? Date.now();
export function gameUuid() {
  if (!source) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => {
    const n = Math.floor(source!() * 16);
    return (c === "x" ? n : (n & 3) | 8).toString(16);
  });
}
