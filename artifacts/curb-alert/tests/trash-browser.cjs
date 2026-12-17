const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const { chromium } = require("playwright");
const { Pool } = require("pg");
const { getWorld } = require("./game-fixtures.cjs");
const base = process.env.REPLIT_DEV_DOMAIN ? `https://${process.env.REPLIT_DEV_DOMAIN}` : "http://127.0.0.1:5000";
const output = "generated-artifacts/trash-checks", world = getWorld();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const ids = [];
let browser, context;
async function post(path, body, status = 200) {
  const r = await fetch(`${base}/api/${path}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const d = await r.json();
  assert.equal(r.status, status, d.error);
  return d;
}
async function main() {
  const name = `Bin${randomBytes(4).toString("hex")}`, password = randomBytes(20).toString("hex");
  let session = await post("auth/register", { name, password, look: {} });
  ids.push(session.id);
  await require("./complete-tutorial.cjs")(base, session);
  const other = await post("auth/register", { name: `Bin${randomBytes(4).toString("hex")}`, password, look: {} });
  ids.push(other.id);
  await require("./complete-tutorial.cjs")(base, other);
  // Scene setup belongs to trusted test fixtures, not browser snapshots.
  async function fixture(bin, transform = state => state) {
    session = await post("join", { token: session.token });
    const state = transform(structuredClone(session.state));
    await pool.query("UPDATE players SET state=$1,x=$2,y=$3,last_seen=$4 WHERE id=$5", [
      { ...state, _saveVersion: session.saveVersion + 1 },
      bin.x, bin.y, new Date(Date.now() - 180000), session.id,
    ]);
  }
  const bin = world.homeDumpster;
  const key = b => `${b.kind}:${b.x}:${b.y}`;
  await fixture(bin, state => ({ ...state, cash: 900000 }));
  browser = await chromium.launch({
    executablePath: execFileSync("which", ["chromium"], { encoding: "utf8" }).trim(),
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await context.addInitScript(() => {
    localStorage.setItem("tweaker_quality", "low");
    localStorage.setItem("tweaker_tips_v2", "1");
  });
  const page = await context.newPage(), errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(base);
  await page.getByPlaceholder("Your street name").fill(name);
  await page.locator('input[type="password"]').fill(password);
  await page.locator('form button[type="submit"]').click();
  async function ready() {
    await page.waitForFunction(() => window.__game?.time > 0, null, { timeout: 60000 });
    await page.evaluate(() => { window.__game.paused = true; });
    await page.getByTestId("save-status").filter({ hasText: "Online · progress saved" }).waitFor();
  }
  async function reload() {
    await page.reload();
    await page.getByRole("button", { name: /PLAY/ }).click();
    await ready();
  }
  async function sync() {
    await page.evaluate(async () => {
      await window.__game.saves.sync();
      if (window.__game.saves.hasUnsavedChanges) await window.__game.saves.sync();
    });
    return post("join", { token: session.token });
  }
  await ready();
  const searched = await page.evaluate(() => {
    const e = window.__game;
    e.computeTarget();
    if (e.target?.type !== "trash") throw new Error("Fixture is not beside a bin");
    e.interact();
    return { expiry: e.state.trashClock + 600, count: e.state.stats.trash };
  });
  await sync();
  let saved = await post("join", { token: session.token });
  assert.equal(saved.state.trashCooldowns[key(bin)], searched.expiry);
  await reload();
  const restored = await page.evaluate(() => {
    const e = window.__game, before = JSON.stringify(e.state);
    e.computeTarget();
    e.interact();
    return { unchanged: before === JSON.stringify(e.state), remaining: e.trashCooldownRemaining(e.world.homeDumpster) };
  });
  assert(restored.unchanged);
  assert(restored.remaining > 590 && restored.remaining <= 600);
  await page.getByRole("button", { name: /Picked clean/ }).waitFor();
  fs.mkdirSync(output, { recursive: true });
  await page.screenshot({ path: `${output}/picked-clean-after-reload.jpg` });
  // Move the test scene through the DB between sessions, retaining the first
  // search. During gameplay the player never teleports or forges a target.
  await page.close();
  // Closing may send a final beacon, so wait for it before installing a fixture.
  await new Promise(resolve => setTimeout(resolve, 300));
  const bin2 = world.trash.find(b => b !== bin);
  await fixture(bin2);
  const secondPage = await context.newPage();
  // Keep the rest of the checks on a new logged-in page.
  await secondPage.goto(base);
  await secondPage.getByRole("button", { name: /PLAY/ }).click();
  await secondPage.waitForFunction(() => window.__game?.time > 0, null, { timeout: 60000 });
  await secondPage.evaluate(() => { window.__game.paused = true; });
  await secondPage.getByTestId("save-status").filter({ hasText: "Online · progress saved" }).waitFor();
  await context.setOffline(true);
  const offline = await secondPage.evaluate(() => {
    const e = window.__game;
    e.computeTarget();
    if (e.target?.type !== "trash") throw new Error("Second fixture is not beside a bin");
    e.interact();
    return e.state.trashClock + 600;
  });
  await secondPage.getByTestId("save-status").filter({ hasText: "Offline · progress not saved" }).waitFor();
  await context.setOffline(false);
  await secondPage.evaluate(async () => {
    await window.__game.saves.sync();
    if (window.__game.saves.hasUnsavedChanges) await window.__game.saves.sync();
  });
  saved = await post("join", { token: session.token });
  assert.equal(saved.state.trashCooldowns[key(bin2)], offline);
  assert.equal(Object.keys(saved.state.trashCooldowns).length, 2);
  await post("sync", { token: session.token, saveVersion: 0, state: session.state }, 409);
  const propertyId = await secondPage.evaluate(() => {
    const e = window.__game;
    return e.world.buildings.find(b => b.purchasable && !e.owned.has(b.id)).id;
  });
  await secondPage.evaluate(id => window.__game.saves.property("buy", id), propertyId);
  saved = await post("auth/login", { name, password });
  assert.equal(Object.keys(saved.state.trashCooldowns).length, 2);
  assert.deepEqual((await post("join", { token: other.token })).state.trashCooldowns, {});
  await secondPage.close();
  await new Promise(resolve => setTimeout(resolve, 300));

  // Trusted near-expiry fixtures keep this test short. From that baseline,
  // clock advancement uses genuine recorded engine frames, never direct edits.
  for (const kind of ["can", "dumpster"]) {
    const b = world.trash.find(b => b.kind === kind);
    await fixture(b, state => ({ ...state, trashCooldowns: { [key(b)]: state.trashClock + 61 } }));
    const p = await context.newPage();
    p.on("pageerror", e => errors.push(e.message));
    await p.goto(base);
    await p.getByRole("button", { name: /PLAY/ }).click();
    await p.waitForFunction(() => window.__game?.time > 0, null, { timeout: 60000 });
    await p.evaluate(() => { window.__game.paused = true; window.__game.computeTarget(); });
    const prompt = p.getByRole("button", { name: /Picked clean/ }), timer = prompt.getByRole("timer");
    await prompt.waitFor();
    assert.equal(await timer.getAttribute("aria-live"), "off");
    for (const viewport of [{ width: 320, height: 568 }, { width: 844, height: 390 }]) {
      await p.setViewportSize(viewport);
      const bounds = await prompt.boundingBox();
      assert(bounds && bounds.x >= 0 && bounds.x + bounds.width <= viewport.width);
      assert(bounds.y >= 0 && bounds.y + bounds.height <= viewport.height);
      assert(await timer.evaluate(el => el.scrollWidth <= el.clientWidth));
      await p.screenshot({ path: `${output}/${kind}-countdown-${viewport.width}.jpg` });
    }
    const before = await p.evaluate(() => {
      const e = window.__game, before = e.state.stats.trash;
      e.paused = false;
      for (let i = 0; i < 1221; i++) e.update(0.05);
      e.paused = true;
      e.computeTarget();
      return before;
    });
    const available = kind === "can" ? "Dig Trash" : "Dumpster Dive";
    await p.getByRole("button", { name: new RegExp(available) }).waitFor();
    await p.getByRole("button", { name: new RegExp(available) }).dispatchEvent("pointerdown");
    await prompt.waitFor();
    await p.evaluate(async () => {
      await window.__game.saves.sync();
      if (window.__game.saves.hasUnsavedChanges) await window.__game.saves.sync();
    });
    saved = await post("join", { token: session.token });
    assert.equal(saved.state.stats.trash, before + 1);
    assert.match(await timer.innerText(), /^Refills in (10:00|9:59)$/);
    await p.close();
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  assert.deepEqual(errors, []);
  console.log("PASS authoritative browser trash: reload, offline reconnect, isolated players, property saves, stale writes, responsive countdowns and replayed expiry for both bin kinds.");
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await context?.close();
  await browser?.close();
  if (ids.length) {
    await pool.query("DELETE FROM properties WHERE owner_id=ANY($1::int[])", [ids]);
    await pool.query("DELETE FROM players WHERE id=ANY($1::int[])", [ids]);
  }
  await pool.end();
});
