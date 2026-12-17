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
    name: `Inv${randomBytes(4).toString("hex")}`, password: randomBytes(20).toString("hex"), look: {},
  });
  id = session.id;
  await require("./complete-tutorial.cjs")(base, session);
  const home = getWorld().home;
  await pool.query("UPDATE players SET state=$1,x=$2,y=$3 WHERE id=$4", [
    { ...session.state, health: 40, inventory: { hotdog: 2, phone: 2 } },
    home.doorX, home.doorY + 24, id,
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
  const page = await context.newPage(), errors = [], rejected = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("response", r => {
    if (r.url().endsWith("/api/sync") && r.status() === 422) rejected.push(r.status());
  });
  async function play() {
    await page.getByRole("button", { name: /PLAY/ }).click();
    await page.waitForFunction(() => window.__game?.time > 0, null, { timeout: 60000 });
    await page.evaluate(() => { window.__game.paused = true; });
    await require("./game-menu-actions.cjs")(page,"Inventory");
  }
  async function sync() {
    const expected = await page.evaluate(async () => {
      const e = window.__game;
      await e.saves.sync();
      if (e.saves.hasUnsavedChanges) await e.saves.sync();
      if (e.saves.blocked) throw new Error("Inventory action blocked saving");
      return JSON.parse(JSON.stringify(e.state));
    });
    const saved = await post("join", { token: session.token });
    assert.deepEqual(saved.state, expected);
    return saved;
  }
  await page.goto(base);
  await play();
  const before = await page.evaluate(() => window.__game.state.health);
  await page.getByRole("button", { name: "Eat", exact: true }).click();
  let saved = await sync();
  assert.equal(saved.state.health, Math.min(100, before + 25));
  assert.equal(saved.state.inventory.hotdog, 1);
  // A separate save after Drop must remain valid as well.
  await page.getByRole("button", { name: "Drop", exact: true }).click();
  saved = await sync();
  assert.deepEqual(saved.state.inventory, { hotdog: 1, phone: 1 });
  await sync(); // subsequent unchanged save
  await page.reload();
  await play();
  assert.deepEqual(await page.evaluate(() => window.__game.state.inventory), { hotdog: 1, phone: 1 });
  const restoredHealth = await page.evaluate(() => window.__game.state.health);
  await page.getByRole("button", { name: "Eat", exact: true }).click();
  await page.getByRole("button", { name: "Eat", exact: true }).waitFor({ state: "hidden" });
  saved = await sync();
  assert.equal(saved.state.health, Math.min(100, restoredHealth + 25));
  await page.getByRole("button", { name: "Drop", exact: true }).click();
  await page.getByRole("button", { name: "Drop", exact: true }).waitFor({ state: "hidden" });
  saved = await sync();
  assert.deepEqual(saved.state.inventory, {});
  await sync();
  fs.mkdirSync("generated-artifacts/save-checks", { recursive: true });
  await page.screenshot({ path: "generated-artifacts/save-checks/inventory-actions.jpg" });
  await page.reload();
  await play();
  assert.deepEqual(await page.evaluate(() => window.__game.state.inventory), {});
  await sync();
  assert.deepEqual(rejected, []);
  assert.deepEqual(errors, []);
  console.log("PASS real inventory UI/API: Eat heals +25 and consumes food; Drop removes items; both save, remain saveable, and persist through repeated reloads.");
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await browser?.close();
  if (id) {
    await pool.query("DELETE FROM properties WHERE owner_id=$1", [id]);
    await pool.query("DELETE FROM players WHERE id=$1", [id]);
  }
  await pool.end();
});
