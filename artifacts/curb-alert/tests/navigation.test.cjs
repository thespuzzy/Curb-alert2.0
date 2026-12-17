const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");

// Test the actual TS modules without adding another runtime/build dependency.
require.extensions[".ts"] = (module, filename) => {
  const source = fs.readFileSync(filename, "utf8");
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  module._compile(output.outputText, filename);
};
const { findStreetRoute, HomeNavigation } = require("../src/lib/game/navigation.ts");
const { getWorld, collidesBuilding, WORLD_PX, BLOCK_PX } = require("../src/lib/game/world.ts");
const world = getWorld();
const home = { x: world.home.doorX, y: world.home.doorY + 12 };

function assertClear(route) {
  assert(route, "a route must exist");
  assert(route.points.length >= 2);
  assert(Number.isFinite(route.distance) && route.distance > 0);
  for (let i = 1; i < route.points.length; i++) {
    const a = route.points[i - 1], b = route.points[i];
    const samples = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 3);
    for (let n = 0; n <= samples; n++) {
      const x = a.x + (b.x - a.x) * n / Math.max(1, samples);
      const y = a.y + (b.y - a.y) * n / Math.max(1, samples);
      assert(x >= 10 && y >= 10 && x <= WORLD_PX - 10 && y <= WORLD_PX - 10);
      assert.equal(collidesBuilding(world, x, y, 9), null, `route clips a building at ${x},${y}`);
    }
  }
}
test("home routes from streets in every district avoid buildings", () => {
  for (const [bx, by] of [[0,0],[2,2],[10,1],[6,6],[11,6],[2,7],[2,11],[10,11],[12,12]]) {
    const start = { x: bx * BLOCK_PX + 32, y: by * BLOCK_PX + 32 };
    const route = findStreetRoute(world, start, home);
    assertClear(route);
    assert.deepEqual(route.points[0], start);
    assert.deepEqual(route.points.at(-1), home);
  }
});
test("routes handle starting in a neighborhood lot and never cut through homes", () => {
  const starts = world.trash.filter(p => !collidesBuilding(world, p.x, p.y, 12)).slice(0, 12);
  for (const start of starts) assertClear(findStreetRoute(world, start, home));
});
test("road-to-road route takes a direct unobstructed street", () => {
  const start = { x: 32, y: 32 }, end = { x: 32, y: 800 };
  const route = findStreetRoute(world, start, end);
  assertClear(route);
  assert(route.distance <= 780, "a clear straight street must not take a detour");
});
test("unreachable endpoints fail explicitly instead of drawing through a wall", () => {
  const building = world.home;
  const blocked = { x: building.x + building.w / 2, y: building.y + building.h / 2 };
  assert.equal(findStreetRoute(world, blocked, home), null);
});
test("navigation recalculates after movement, clears and detects arrival", () => {
  const navigation = new HomeNavigation();
  const start = { x: 32, y: 32 };
  assert.equal(navigation.start(world, start), true);
  assertClear(navigation.route);
  const revision = navigation.revision;
  navigation.update(world, { x: 32, y: 400 }, 2);
  assert(navigation.revision > revision);
  assert.equal(navigation.route.points[0].y, 400);
  navigation.update(world, home, 3);
  assert.equal(navigation.arrived, true);
  assert.equal(navigation.active, false);
  assert.equal(navigation.route, null);
  navigation.start(world, start);
  assert.equal(navigation.arrived, false);
  navigation.cancel();
  assert.equal(navigation.route, null);
  assert.equal(navigation.active, false);
});
test("already home does not activate a redundant route", () => {
  const navigation = new HomeNavigation();
  assert.equal(navigation.start(world, home), true);
  assert.equal(navigation.arrived, true);
  assert.equal(navigation.active, false);
});
