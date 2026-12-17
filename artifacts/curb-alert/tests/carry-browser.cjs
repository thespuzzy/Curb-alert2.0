const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const { chromium } = require("playwright");
const { Pool } = require("pg");
const { getWorld } = require("./game-fixtures.cjs");
if (process.env.REPLIT_DEPLOYMENT === "1") throw new Error("Development fixtures only");
const base = `https://${process.env.REPLIT_DEV_DOMAIN}`;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
let browser, id;
async function post(path, body) {
  const r = await fetch(`${base}/api/${path}`, { method: "POST",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await r.json(); assert.equal(r.status, 200, data.error); return data;
}
(async () => {
  const name = `Bag${randomBytes(4).toString("hex")}`, password = randomBytes(20).toString("hex");
  const session = await post("auth/register", { name, password, look: {} }); id = session.id;
  await require("./complete-tutorial.cjs")(base, session);
  const pawn = getWorld().buildings.find(b => b.kind === "pawn");
  await pool.query("UPDATE players SET state=$1,x=$2,y=$3 WHERE id=$4", [
    { ...session.state, cash: 2000, inventory: { phone: 20 }, upgrades: ["duffel"] },
    pawn.doorX, pawn.doorY + (pawn.doorSide === "top" ? -12 : 12), id]);
  browser = await chromium.launch({ executablePath: execFileSync("which", ["chromium"], { encoding: "utf8" }).trim(),
    headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await context.addInitScript(() => {
    localStorage.setItem("tweaker_quality", "low"); localStorage.setItem("tweaker_tips_v2", "1");
  });
  const page = await context.newPage(), errors = [], rejected = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("response", r => { if (r.url().endsWith("/api/sync") && r.status() >= 400) rejected.push(r.status()); });
  await page.goto(base);
  await page.getByPlaceholder("Your street name").fill(name);
  await page.locator('input[type="password"]').fill(password);
  await page.locator("form").getByRole("button", { name: "LOG IN", exact: true }).click();
  await page.waitForFunction(() => window.__game?.time > 0, null, { timeout: 90000 });
  async function sync() {
    await page.evaluate(async () => {
      const e = window.__game; e.paused = true;
      await e.saves.sync(); if (e.saves.hasUnsavedChanges) await e.saves.sync();
      if (e.saves.blocked) throw new Error("Cart save blocked");
    });
    return post("join", { token: session.token });
  }
  const target = await page.evaluate(() => {
    const e = window.__game; e.paused = true; e.computeTarget(); return e.target?.type;
  });
  assert.equal(target, "building", "Fixture must resolve the pawn door, not nearby trash");
  await page.evaluate(() => window.__game.interact());
  const buy = page.getByRole("button", { name: /Shopping Cart/ });
  await buy.click();
  await page.waitForFunction(() => window.__game.state.cartEquipped === true);
  let saved = await sync(); assert.equal(saved.state.cash, 1100);
  await page.getByRole("button", { name: "✕", exact: true }).click();
  await require("./game-menu-actions.cjs")(page,"Inventory");
  assert.equal(await page.getByRole("progressbar", { name: "Carried weight" }).getAttribute("aria-valuenow"), "20");
  fs.mkdirSync("generated-artifacts/carry", { recursive: true });
  await page.screenshot({ path: "generated-artifacts/carry/stash-phone.jpg" });
  await page.getByRole("button", { name: "Put cart away", exact: true }).click();
  saved = await sync(); assert.equal(saved.state.cartEquipped, false);
  assert.deepEqual(saved.state.upgrades, ["duffel", "cart"]);
  await page.getByRole("button", { name: "Equip cart", exact: true }).click();
  saved = await sync(); assert.equal(saved.state.cartEquipped, true);
  assert.deepEqual(saved.state.inventory, { phone: 20 });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.setViewportSize({ width: 844, height: 390 });
  assert(await page.getByRole("button", { name: "Put cart away", exact: true }).isVisible());
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.getByRole("button", { name: "✕", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: "generated-artifacts/carry/cart-third-person.jpg" });
  await sync();
  await page.reload();
  const play = page.getByRole("button", { name: /PLAY/ });
  await play.waitFor(); await play.click();
  await page.waitForFunction(() => window.__game?.time > 0, null, { timeout: 90000 });
  assert.equal(await page.evaluate(() => window.__game.state.cartEquipped), true);
  assert.deepEqual(await page.evaluate(() => window.__game.state.inventory), { phone: 20 });
  await require("./game-menu-actions.cjs")(page,"Inventory");
  await page.getByRole("button", { name: "Put cart away", exact: true }).click();
  saved = await sync(); assert.equal(saved.state.cartEquipped, false);
  await page.getByRole("button", { name: "✕", exact: true }).click();
  await page.screenshot({ path: "generated-artifacts/carry/duffel-third-person.jpg" });
  assert.deepEqual(errors, []); assert.deepEqual(rejected, []);
  console.log("PASS phone pawn purchase, Stash equipment, shared contents, portrait/landscape layout, signed-in rendering and reload persistence.");
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => {
  if (browser) await browser.close();
  if (id) { await pool.query("DELETE FROM properties WHERE owner_id=$1", [id]); await pool.query("DELETE FROM players WHERE id=$1", [id]); }
  await pool.end();
});
