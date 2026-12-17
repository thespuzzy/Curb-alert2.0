const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const { chromium } = require("playwright");
const { Pool } = require("pg");
require("./game-fixtures.cjs");
const { getWorld } = require("../src/lib/game/world.ts");
const { shopKind } = require("../src/lib/game/commerce.ts");
if (process.env.REPLIT_DEPLOYMENT === "1") throw new Error("Development fixtures only.");
const base = process.env.REPLIT_DEV_DOMAIN ? `https://${process.env.REPLIT_DEV_DOMAIN}` : "http://127.0.0.1:5000";
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
let browser, id;
async function post(path, body) {
  const r = await fetch(`${base}/api/${path}`, { method: "POST",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await r.json();
  assert.equal(r.status, 200, data.error);
  return data;
}
async function main() {
  const name = `Food${randomBytes(4).toString("hex")}`, password = randomBytes(16).toString("hex");
  const session = await post("auth/register", { name, password, look: {} });
  id = session.id;
  await require("./complete-tutorial.cjs")(base, session);
  const grocery = getWorld().buildings.find(b => shopKind(b) === "grocery");
  await pool.query("UPDATE players SET state=$1,x=$2,y=$3 WHERE id=$4", [
    { ...session.state, health: 50, cash: 100 },
    grocery.doorX, grocery.doorY + (grocery.doorSide === "top" ? -24 : 24), id,
  ]);
  browser = await chromium.launch({
    executablePath: execFileSync("which", ["chromium"], { encoding: "utf8" }).trim(),
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(() => {
    localStorage.setItem("tweaker_quality", "low");
    localStorage.setItem("tweaker_tips_v2", "1");
  });
  const page = await context.newPage(), errors = [], rejected = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("response", r => {
    if (/\/api\/(sync|property)$/.test(r.url()) && r.status() >= 400) rejected.push(`${r.status()} ${r.url()}`);
  });
  await page.goto(base);
  await page.getByPlaceholder("Your street name").fill(name);
  await page.locator('input[type="password"]').fill(password);
  await page.locator("form").getByRole("button", { name: "LOG IN", exact: true }).click();
  await page.waitForFunction(() => window.__game?.time > 0, null, { timeout: 60000 });
  await page.evaluate(() => {
    const e = window.__game;
    e.paused = true;
    e.computeTarget();
    e.interact();
  });
  await page.getByRole("heading", { name: "Food to go" }).waitFor();
  const initialHealth = await page.evaluate(() => window.__game.state.health);
  await page.getByRole("combobox", { name: "Pack quantity" }).selectOption("2");
  await page.getByRole("button", { name: "Pack 2 Fresh apple for $8", exact: true }).click();
  await page.waitForFunction(() => window.__game.state.inventory.food_apple === 2);
  assert.equal(await page.evaluate(() => window.__game.state.health), initialHealth);
  let saved = await post("join", { token: session.token });
  assert.equal(saved.state.inventory.food_apple, 2);
  assert.equal(saved.state.cash, 92);
  assert(await page.getByRole("button", { name: "Buy and eat Deli sandwich for $10" }).isEnabled());
  fs.mkdirSync("generated-artifacts/commerce", { recursive: true });
  await page.screenshot({ path: "generated-artifacts/commerce/grocery-phone.jpg" });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.getByRole("button", { name: "✕", exact: true }).click();
  await require("./game-menu-actions.cjs")(page,"Inventory");
  const eat = page.getByRole("button", { name: "Eat Fresh apple", exact: true });
  await eat.click();
  async function save() {
    const expected = await page.evaluate(async () => {
      const e = window.__game;
      await e.saves.sync();
      if (e.saves.hasUnsavedChanges) await e.saves.sync();
      if (e.saves.blocked) throw new Error("Food action blocked saving");
      return JSON.parse(JSON.stringify(e.state));
    });
    const result = await post("join", { token: session.token });
    assert.deepEqual(result.state, expected);
    return result;
  }
  saved = await save();
  assert.equal(saved.state.health, Math.min(100, initialHealth + 15));
  assert.equal(saved.state.inventory.food_apple, 1);
  await page.screenshot({ path: "generated-artifacts/commerce/stash-phone.jpg" });
  // Resume with the committed revision, then consume the last unit through UI.
  await page.reload();
  await page.getByRole("button", { name: /PLAY/ }).click();
  await page.waitForFunction(() => window.__game?.time > 0, null, { timeout: 60000 });
  await page.evaluate(() => { window.__game.paused = true; });
  await require("./game-menu-actions.cjs")(page,"Inventory");
  assert.equal(await page.evaluate(() => window.__game.state.inventory.food_apple), 1);
  const resumedHealth = await page.evaluate(() => window.__game.state.health);
  await eat.click();
  await eat.waitFor({ state: "hidden" });
  saved = await save();
  assert.equal(saved.state.health, Math.min(100, resumedHealth + 15));
  assert(!Object.hasOwn(saved.state.inventory, "food_apple"));
  assert.deepEqual(errors, []);
  assert.deepEqual(rejected, []);
  console.log("PASS phone grocery and stash UI: pack quantities, no instant healing, save/reload, Eat control, healing and stack removal, no rejected saves or browser errors.");
}
main().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => {
  await browser?.close();
  if (id) {
    await pool.query("DELETE FROM properties WHERE owner_id=$1", [id]);
    await pool.query("DELETE FROM players WHERE id=$1", [id]);
  }
  await pool.end();
});
