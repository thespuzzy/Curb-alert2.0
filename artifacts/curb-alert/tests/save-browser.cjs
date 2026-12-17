const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { chromium } = require("playwright");
const { Pool } = require("pg");
const fs = require("node:fs");
const { getWorld } = require("./game-fixtures.cjs");
const base = process.env.REPLIT_DEV_DOMAIN ? `https://${process.env.REPLIT_DEV_DOMAIN}` : "http://127.0.0.1:5000";
let browser, id;
async function post(path, body) {
  const r = await fetch(`${base}/api/${path}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  assert.equal(r.status, 200);
  return r.json();
}
async function main() {
  let session = await post("auth/register", {
    name: `Tabs${randomBytes(4).toString("hex")}`, password: randomBytes(20).toString("hex"), look: {},
  });
  id = session.id;
  await require("./complete-tutorial.cjs")(base, session);
  // Valuable fixtures must be installed by the test's trusted DB connection,
  // not by granting cash/items through the browser's sync endpoint.
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const home = getWorld().home;
    await pool.query("UPDATE players SET state=$1,x=$2,y=$3 WHERE id=$4",
      [{ ...session.state, cash: 900000, inventory: { copper: 5 } }, home.doorX, home.doorY + 24, id]);
  } finally { await pool.end(); }
  session = await post("join", { token: session.token });
  browser = await chromium.launch({
    executablePath: execFileSync("which", ["chromium"], { encoding: "utf8" }).trim(),
    headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--disable-background-timer-throttling", "--disable-renderer-backgrounding"],
  });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(token => {
    localStorage.setItem("tweaker_token", token);
    localStorage.setItem("tweaker_quality", "low");
    localStorage.setItem("tweaker_tips_v2", "1");
  }, session.token);
  const errors = [];
  const first = await context.newPage(), second = await context.newPage();
  for (const p of [first, second]) {
    p.on("pageerror", e => errors.push(e.message));
    p.on("response", async r => {
      if (r.url().endsWith("/api/sync") && r.status() === 422) {
        const { inputs, x, y } = r.request().postDataJSON();
        console.error("Rejected browser gameplay:", await r.json(), {
          x, y, commands: inputs.filter(i => i.method !== "update"),
          invalidFrames: inputs.filter(i => i.method === "update" && (
            i.args[0] < 0 || i.args[0] > 0.05 || i.controls.vision < 0.6 || i.controls.vision > 1 ||
            Math.abs(i.controls.x) > 1 || Math.abs(i.controls.y) > 1)),
        });
      }
    });
  }
  // Both pages load /join at revision zero, before either starts playing.
  await first.goto(base);
  await first.getByRole("button", { name: /PLAY/ }).waitFor();
  await second.goto(base);
  await second.getByRole("button", { name: /PLAY/ }).waitFor();
  await first.bringToFront();
  await first.getByRole("button", { name: /PLAY/ }).click();
  await first.waitForFunction(() => window.__game?.time > 0, null, { timeout: 60000 });
  // Real keyboard movement must replay identically in Node and Chromium.
  await first.keyboard.down("d");
  await first.waitForTimeout(200);
  await first.keyboard.up("d");
  await first.evaluate(() => { window.__game.paused = true; });
  const status = first.getByTestId("save-status");
  await status.filter({ hasText: "Online · progress saved" }).waitFor();
  // Observe actual toast insertions, not just currently visible messages.
  await first.evaluate(() => {
    window.saveNotices = [];
    new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node.nodeType === 1 && /^(Progress is not saving|Connection restored|Session expired)/.test(node.textContent)) {
          window.saveNotices.push(node.textContent);
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
  let failure = 503, attempts = 0;
  await first.route("**/api/sync", route => {
    attempts++;
    return failure ? route.fulfill({
      status: failure, contentType: "text/html", body: "Service unavailable",
    }) : route.continue();
  });
  await first.evaluate(() => { window.__game.moveCash(true, 7); });
  await status.filter({ hasText: "Not saving · keep game open" }).waitFor();
  const retryStart = attempts;
  await first.waitForFunction(() => window.saveNotices.length === 1);
  fs.mkdirSync("generated-artifacts/save-checks", { recursive: true });
  await first.screenshot({ path: "generated-artifacts/save-checks/save-error.jpg" });
  await new Promise(resolve => setTimeout(resolve, 4200));
  assert(attempts >= retryStart + 2, "HTTP failures retry automatically");
  assert.equal(await first.evaluate(() => window.saveNotices.length), 1, "one warning per outage");
  // All account logout controls go through the final-save/warning gate.
  await require("./game-menu-actions.cjs")(first,"Help");
  const cancelled = first.waitForEvent("dialog");
  await first.getByRole("button", { name: "🚪 Log out", exact: true }).click();
  const warning = await cancelled;
  assert.match(warning.message(), /NOT reached the server/);
  await warning.dismiss();
  assert(await first.evaluate(() => !!localStorage.getItem("tweaker_token")));
  await first.getByRole("button", { name: "✕", exact: true }).click();
  failure = 0;
  await status.filter({ hasText: "Online · progress saved" }).waitFor();
  await first.getByText("Connection restored — progress saved to the server.", { exact: true }).waitFor();
  assert.equal((await post("join", { token: session.token })).state.cash,
    await first.evaluate(() => window.__game.state.cash));
  // A real browser network outage shows offline status without removing login.
  await context.setOffline(true);
  await first.evaluate(() => { window.__game.moveCash(true, 11); });
  await status.filter({ hasText: "Offline · progress not saved" }).waitFor();
  await first.waitForFunction(() => window.__game.saves.status === "error");
  await context.setOffline(false);
  await status.filter({ hasText: "Online · progress saved" }).waitFor();
  assert.equal((await post("join", { token: session.token })).state.cash,
    await first.evaluate(() => window.__game.state.cash));
  // Expired auth must not silently discard the running game.
  failure = 401;
  await status.filter({ hasText: "Not saving · session expired" }).waitFor();
  assert(await first.evaluate(() => !!window.__game && !!localStorage.getItem("tweaker_token")));
  failure = 0;
  await status.filter({ hasText: "Online · progress saved" }).waitFor();
  await first.waitForFunction(() => window.saveNotices.length === 6);
  await first.screenshot({ path: "generated-artifacts/save-checks/save-recovered.jpg" });
  await first.unroute("**/api/sync");
  // Exercise the real coordinator, simultaneous property calls and syncs.
  const bought = await first.evaluate(async () => {
    const e = window.__game;
    e.paused = true;
    const initialCash = e.state.cash;
    const free = e.world.buildings.filter(b => b.purchasable && !e.owned.has(b.id)).slice(0, 2);
    await Promise.all([e.saves.property("buy", free[0].id), e.saves.property("buy", free[1].id), e.saves.sync()]);
    return { cash: e.state.cash, prices: free.map(b => b.price), initialCash };
  });
  assert.equal(bought.cash, bought.initialCash - bought.prices[0] - bought.prices[1]);
  let saved = await post("join", { token: session.token });
  assert.equal(saved.state.cash, bought.cash);
  assert.equal(saved.state.inventory.copper, 5);
  await second.bringToFront();
  await second.getByRole("button", { name: /PLAY/ }).dispatchEvent("click");
  await second.getByRole("button", { name: "RELOAD LATEST SAVE" }).waitFor({ timeout: 60000 });
  assert(await second.evaluate(() => window.__game.saves.blocked && window.__game.paused));
  fs.mkdirSync("generated-artifacts/save-checks", { recursive: true });
  await second.screenshot({ path: "generated-artifacts/save-checks/two-tab-conflict.jpg" });
  saved = await post("join", { token: session.token });
  assert.equal(saved.state.cash, bought.cash);
  assert.equal(saved.state.inventory.copper, 5);
  // A blocked tab's pagehide sends no stale beacon.
  await second.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide")));
  assert.equal((await post("join", { token: session.token })).state.cash, bought.cash);
  await second.close();
  // Real sendBeacon: idle pagehide persists a last change; duplicate pagehide
  // cannot replay it. Trigger inside a completed sync continuation to ensure
  // the periodic timer cannot interleave with the test.
  const finalCash = await first.evaluate(async () => {
    const e = window.__game;
    await e.saves.sync();
    e.moveCash(false, 17);
    window.dispatchEvent(new PageTransitionEvent("pagehide"));
    window.dispatchEvent(new PageTransitionEvent("pagehide"));
    return e.state.cash;
  });
  await first.waitForFunction(() => window.__game.saves.blocked);
  for (let i = 0; i < 50; i++) {
    saved = await post("join", { token: session.token });
    if (saved.state.cash === finalCash) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.equal(saved.state.cash, finalCash);
  // Healthy logout waits for an older in-flight snapshot, then saves changes
  // made after that request began before clearing the account.
  await first.close();
  const logoutPage = await context.newPage();
  logoutPage.on("pageerror", e => errors.push(e.message));
  await logoutPage.goto(base);
  await logoutPage.getByRole("button", { name: /PLAY/ }).click();
  await logoutPage.waitForFunction(() => window.__game?.time > 0, null, { timeout: 60000 });
  await logoutPage.evaluate(() => { window.__game.paused = true; });
  await logoutPage.getByTestId("save-status").filter({ hasText: "Online · progress saved" }).waitFor();
  await require("./game-menu-actions.cjs")(logoutPage,"Help");
  let releaseSave, markStarted;
  const started = new Promise(resolve => { markStarted = resolve; });
  const release = new Promise(resolve => { releaseSave = resolve; });
  await logoutPage.route("**/api/sync", async route => {
    markStarted();
    await release;
    await route.continue();
  });
  await started;
  const logoutCash = await logoutPage.evaluate(() => {
    window.__game.moveCash(true, 23);
    return window.__game.state.cash;
  });
  let dialogs = 0;
  logoutPage.on("dialog", async d => { dialogs++; await d.dismiss(); });
  await logoutPage.getByRole("button", { name: "🚪 Log out", exact: true }).click();
  assert(await logoutPage.evaluate(() => !!localStorage.getItem("tweaker_token")), "logout waits for save");
  releaseSave();
  await logoutPage.waitForFunction(() => !localStorage.getItem("tweaker_token"));
  assert.equal(dialogs, 0, "healthy logout needs no loss warning");
  assert.equal((await post("join", { token: session.token })).state.cash, logoutCash);
  assert.deepEqual(errors, []);
  console.log("PASS real browser/API: HTTP errors/retries, offline/recovery, deduplicated notices, expired auth, cancel/healthy logout, in-flight changes, serialized property+sync queue, two-tab conflicts, unload beacons.");
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await browser?.close();
  if (id) {
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    try {
      await pool.query("DELETE FROM properties WHERE owner_id=$1", [id]);
      await pool.query("DELETE FROM players WHERE id=$1", [id]);
    } finally { await pool.end(); }
  }
});
