const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const { chromium } = require("playwright");
const { Pool } = require("pg");
const { getWorld } = require("./game-fixtures.cjs");
const base = process.env.REPLIT_DEV_DOMAIN ? `https://${process.env.REPLIT_DEV_DOMAIN}` : "http://127.0.0.1:5000";
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
let browser, id;
async function post(path, body) {
  const r = await fetch(`${base}/api/${path}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const d = await r.json();
  assert.equal(r.status, 200, d.error);
  return d;
}
async function main() {
  const session = await post("auth/register", {
    name: `Heist${randomBytes(4).toString("hex")}`, password: randomBytes(20).toString("hex"), look: {},
  });
  id = session.id;
  await require("./complete-tutorial.cjs")(base, session);
  const house = getWorld().buildings.find(b => b.kind === "house");
  // Only a trusted DB fixture supplies the starting location/resources.
  await pool.query("UPDATE players SET state=$1,x=$2,y=$3 WHERE id=$4", [
    { ...session.state, meth: 2, cash: 1000, upgrades: ["duffel", "cart"] },
    house.doorX, house.doorY + (house.doorSide === "top" ? -24 : 24), id,
  ]);
  browser = await chromium.launch({
    executablePath: execFileSync("which", ["chromium"], { encoding: "utf8" }).trim(),
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(token => {
    localStorage.setItem("tweaker_token", token);
    localStorage.setItem("tweaker_quality", "low");
    localStorage.setItem("tweaker_tips_v2", "1");
  }, session.token);
  const page = await context.newPage(), errors = [], rejected = [], syncMethods = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("response", r => {
    if (r.url().endsWith("/api/sync") && r.status() === 422) rejected.push(r.status());
  });
  page.on("request", r => {
    if (r.url().endsWith("/api/sync")) syncMethods.push(...(r.postDataJSON().inputs ?? []).map(i => i.method));
  });
  await page.goto(base);
  await page.getByRole("button", { name: /PLAY/ }).click();
  await page.waitForFunction(() => window.__game?.time > 0, null, { timeout: 60000 });
  const error = await page.evaluate(buildingId => {
    const e = window.__game;
    return e.beginBreakIn(e.world.buildings[buildingId]);
  }, house.id);
  assert.equal(error, null);
  const interior = page.getByTestId("heist-interior");
  await interior.waitFor({ timeout: 60000 });
  const lootId = await page.evaluate(() => window.__game.heist.loot[0].id);
  // These keys belong to the world controls and must not execute/journal
  // gameplay commands while the interior is active.
  for (const key of ["f", "q", "g", "Space"]) await page.keyboard.press(key);
  assert.equal(await page.evaluate(() => window.__game.state.meth), 2);
  assert(await page.evaluate(() => !!window.__game.heist && window.__game.keys.size === 0));
  await page.getByTestId(`heist-loot-${lootId}`).dispatchEvent("pointerdown");
  await page.waitForFunction(spotId => window.__game.heist?.loot.find(l => l.id === spotId)?.taken, lootId);
  // Persist a real loot grant while still inside, then use the documented E
  // shortcut. It must journal only endHeist, not the street interact command.
  await page.evaluate(async () => {
    await window.__game.saves.sync();
    if (window.__game.saves.hasUnsavedChanges) await window.__game.saves.sync();
  });
  syncMethods.length = 0;
  await page.keyboard.press("e");
  await interior.waitFor({ state: "hidden" });
  const expected = await page.evaluate(async () => {
    const e = window.__game;
    e.paused = true;
    await e.saves.sync();
    if (e.saves.hasUnsavedChanges) await e.saves.sync();
    if (e.saves.blocked) throw new Error("Heist exit blocked saving");
    return JSON.parse(JSON.stringify(e.state));
  });
  const saved = await post("join", { token: session.token });
  assert.deepEqual(saved.state, expected);
  assert.equal(saved.state.stats.breakins, 1);
  assert(syncMethods.includes("endHeist"));
  for (const method of ["interact", "attack", "useMeth", "exitCar"]) assert(!syncMethods.includes(method), method);
  assert.deepEqual(rejected, []);
  fs.mkdirSync("generated-artifacts/save-checks", { recursive: true });
  await page.screenshot({ path: "generated-artifacts/save-checks/heist-keyboard-exit.jpg" });
  await page.reload();
  await page.getByRole("button", { name: /PLAY/ }).click();
  await page.waitForFunction(() => window.__game?.time > 0, null, { timeout: 60000 });
  const restored = await page.evaluate(() => {
    const e = window.__game;
    e.paused = true;
    return { cash: e.state.cash, meth: e.state.meth, inventory: e.state.inventory, breakins: e.state.stats.breakins, heist: !!e.heist };
  });
  assert.deepEqual(restored, {
    cash: expected.cash, meth: expected.meth, inventory: expected.inventory, breakins: 1, heist: false,
  });
  assert.deepEqual(errors, []);
  console.log("PASS real browser/API: F/Q/G/Space ignored inside, real loot saved, E exits without street commands, subsequent sync and reload retain the haul.");
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await browser?.close();
  if (id) {
    await pool.query("DELETE FROM properties WHERE owner_id=$1", [id]);
    await pool.query("DELETE FROM players WHERE id=$1", [id]);
  }
  await pool.end();
});
