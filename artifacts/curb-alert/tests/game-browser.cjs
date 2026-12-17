const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const { chromium } = require("playwright");
const { Pool } = require("pg");

// Uses real registration/login and removes only its own temporary player.
// Run while the app workflow is running: npm run test:game-browser
const base = process.env.REPLIT_DEV_DOMAIN ? `https://${process.env.REPLIT_DEV_DOMAIN}` : "http://127.0.0.1:5000";
const output = "generated-artifacts/game-checks";
async function main() {
  let browser, context, id;
  const errors = [];
  try {
    const name = `MapCheck${randomBytes(3).toString("hex")}`;
    const password = randomBytes(20).toString("hex");
    const registration = await fetch(`${base}/api/auth/register`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, password, look: {} }),
    });
    assert.equal(registration.status, 200, "test player registration");
    const session = await registration.json();
    await require("./complete-tutorial.cjs")(base, session);
    session.testPassword = password;
    id = session.id;
    const sync = await fetch(`${base}/api/sync`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: session.token, saveVersion: session.saveVersion, state: session.state, x: 2336, y: 2720 }),
    });
    assert.equal(sync.status, 200);
    browser = await chromium.launch({
      executablePath: execFileSync("which", ["chromium"], { encoding: "utf8" }).trim(),
      headless: true,
      args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    });
    context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
    const page = await context.newPage();
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => {
      if (message.type() === "error" && !message.text().includes("404")) errors.push(message.text());
      if (/mergeGeometries\(\) failed|PCFSoftShadowMap has been removed/.test(message.text())) errors.push(message.text());
    });
    await page.goto(base, { waitUntil: "networkidle" });
    await page.getByPlaceholder("Your street name").fill(name);
    await page.locator('input[type="password"]').fill(password);
    await page.locator('form button[type="submit"]').click();
    await page.getByRole("button", { name: "Enlarge city map" }).waitFor({ timeout: 60000 });
    await page.waitForFunction(() => window.__game?.time > 0.5, { timeout: 60000 });
    await require("./controls-browser-checks.cjs")(page, output);
    if (process.env.CONTROLS_ONLY) {
      assert.deepEqual(errors, [], "no JavaScript or WebGL errors");
      return;
    }

    // Home control must create a route without replacing the properties feature.
    if (!process.env.FEATURES_ONLY && !process.env.ART_ONLY) {
    await require("./game-menu-actions.cjs")(page,"Route home");
    await page.waitForFunction(() => window.__game.navigation.active && window.__game.navigation.route?.points.length > 1);
    await page.getByRole("button", { name: "Enlarge city map" }).click();
    const dialog = page.getByRole("dialog", { name: "CITY MAP" });
    await dialog.waitFor();
    assert(await dialog.getByText("Guiding you home", { exact: true }).isVisible());
    assert(await dialog.getByRole("button", { name: "My properties" }).isVisible());
    const box = await dialog.boundingBox();
    assert(box.x >= 0 && box.y >= 0 && box.x + box.width <= 391 && box.y + box.height <= 845,
      "mobile map must fit inside the viewport");
    const position = await page.evaluate(() => ({ x: window.__game.x, y: window.__game.y }));
    await page.keyboard.down("w");
    await page.waitForTimeout(250);
    await page.keyboard.up("w");
    const after = await page.evaluate(() => ({ x: window.__game.x, y: window.__game.y }));
    assert(Math.hypot(position.x - after.x, position.y - after.y) < 1, "map keys must not move the player");
    fs.mkdirSync(output, { recursive: true });
    await page.screenshot({ path: `${output}/mobile-city-map.jpg` });
    await dialog.getByRole("button", { name: "Clear route", exact: true }).click();
    assert.equal(await page.evaluate(() => window.__game.navigation.active), false);
    await dialog.getByRole("button", { name: "Route home", exact: true }).click();
    assert.equal(await page.evaluate(() => window.__game.navigation.active), true);
    await page.keyboard.press("Escape");
    assert.equal(await dialog.count(), 0);
    await page.screenshot({ path: `${output}/mobile-game.jpg` });

    // Arrival, route recalculation and properties remain functional.
    const revision = await page.evaluate(() => window.__game.navigation.revision);
    await page.evaluate(() => { window.__game.x = 1952; window.__game.y = 2720; });
    await page.waitForFunction(r => window.__game.navigation.revision > r, revision);
    await page.evaluate(() => {
      const game = window.__game;
      game.x = game.world.home.doorX;
      game.y = game.world.home.doorY + 16;
    });
    await page.waitForFunction(() => window.__game.navigation.arrived && !window.__game.navigation.active);
    await require("./game-menu-actions.cjs")(page,"My properties");
    assert(await page.getByRole("heading", { name: /My Properties/ }).isVisible());
    await page.getByRole("button", { name: "✕", exact: true }).click();

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole("button", { name: "Enlarge city map" }).click();
    await dialog.waitFor();
    await page.screenshot({ path: `${output}/desktop-city-map.jpg` });
    await page.setViewportSize({ width: 844, height: 390 });
    await page.screenshot({ path: `${output}/landscape-city-map.jpg` });
    const landscapeBox = await dialog.boundingBox();
    assert(landscapeBox.x >= 0 && landscapeBox.y >= 0 &&
      landscapeBox.x + landscapeBox.width <= 845 && landscapeBox.y + landscapeBox.height <= 391,
      "landscape map dialog must fit within the viewport");
    const landscapeAction = await dialog.getByRole("button", { name: "My properties" }).boundingBox();
    assert(landscapeAction.y + landscapeAction.height <= 391,
      "landscape map controls must be visible without scrolling");
    await dialog.getByRole("button", { name: "Close city map" }).click();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.screenshot({ path: `${output}/desktop-game.jpg` });
    // Switch quality to ensure recreated renderers release/recreate route resources.
    await page.evaluate(() => { window.__game.x = 2336; window.__game.y = 2720; });
    await require("./game-menu-actions.cjs")(page,"Route home");
    await require("./game-menu-actions.cjs")(page,"Graphics quality");
    await page.waitForTimeout(700);
    await require("./game-menu-actions.cjs")(page,"Graphics quality");
    await page.waitForTimeout(700);
    assert(!await page.getByText("Your device couldn't start 3D graphics.", { exact: false }).count());
    assert.equal(await page.evaluate(() => window.__game.navigation.active), true);
    }
    if (!process.env.ART_ONLY) await require("./vehicle-browser-checks.cjs")(page, session, base, output);
    await require("./art-browser-checks.cjs")(page, session, base, output);
    assert.deepEqual(errors, [], "no JavaScript or WebGL errors");
    if (!process.env.FEATURES_ONLY && !process.env.ART_ONLY) console.log("PASS: real login, rendered mobile/desktop game, map expand/close, home routing, cancel/restart, live reroute, arrival, properties, input isolation and graphics-quality changes.");
    console.log(`Screenshots: ${output}`);
  } finally {
    await context?.close();
    await browser?.close();
    if (id) {
      const pool = new Pool({ connectionString: process.env.DATABASE_URL });
      try {
        await pool.query("DELETE FROM players WHERE id = $1", [id]);
      } finally { await pool.end(); }
      console.log("Temporary browser-check player removed.");
    }
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
