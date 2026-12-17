const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { chromium } = require("playwright");
const { Pool } = require("pg");
const fs = require("node:fs");
if (process.env.REPLIT_DEPLOYMENT === "1") throw new Error("Development fixtures only");
const base = process.env.REPLIT_DEV_DOMAIN ? `https://${process.env.REPLIT_DEV_DOMAIN}` : "http://127.0.0.1:5000";
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
let browser, id;
(async () => {
  const name = `Learn${randomBytes(4).toString("hex")}`, password = randomBytes(16).toString("hex");
  const r = await fetch(`${base}/api/auth/register`, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, password, look: {} }) });
  assert.equal(r.status, 200);
  const s = await r.json(); id = s.id;
  browser = await chromium.launch({ executablePath: execFileSync("which", ["chromium"], { encoding: "utf8" }).trim(),
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await context.addInitScript(() => localStorage.setItem("tweaker_quality", "low"));
  const page = await context.newPage(), errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(base);
  await page.getByPlaceholder("Your street name").fill(name);
  await page.locator('input[type=password]').fill(password);
  await page.locator("form").getByRole("button", { name: "LOG IN", exact: true }).click();
  await page.getByRole("heading", { name: "Welcome to the streets" }).waitFor();
  assert.equal(await page.getByRole("button", { name: /skip|close|back/i }).count(), 0);
  assert.equal(await page.evaluate(() => !!window.__game), false, "game cannot start before tutorial");
  await page.keyboard.press("Escape");
  await page.getByRole("heading", { name: "Welcome to the streets" }).waitFor();
  fs.mkdirSync("generated-artifacts/tutorial", { recursive: true });
  await page.screenshot({ path: "generated-artifacts/tutorial/portrait.jpg" });
  // A failed save must keep the same step, with a usable retry.
  let fail = true;
  await page.route("**/api/tutorial", async route => {
    if (fail) { fail = false; return route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"Connection interrupted. Try again."}' }); }
    await route.continue();
  });
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("alert").getByText("Connection interrupted. Try again.").waitFor();
  await page.getByRole("heading", { name: "Welcome to the streets" }).waitFor();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("heading", { name: "Move and look around" }).waitFor();
  await page.reload();
  await page.getByRole("button", { name: /PLAY/ }).click();
  await page.getByRole("heading", { name: "Move and look around" }).waitFor();
  await page.setViewportSize({ width: 844, height: 390 });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: "generated-artifacts/tutorial/landscape.jpg" });
  for (const title of ["Scavenge and manage your bag", "Find your way and choose missions", "Heal and protect your progress", "Stay safe out there"]) {
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.getByRole("heading", { name: title }).waitFor();
  }
  assert.equal(await page.evaluate(() => !!window.__game), false);
  await page.setViewportSize({ width: 390, height: 844 });
  // Review remains usable during a save outage. Keep this UI check separate
  // from the known software-WebGL/reconnect race; tutorial-api tests real saves.
  await page.route("**/api/sync", route => route.abort());
  await page.getByRole("button", { name: "Start playing" }).dispatchEvent("click");
  await page.getByRole("button", { name: "Enlarge city map" }).waitFor({ timeout: 60000 });
  // Replay in Help retains this engine; it must not recreate an old save writer.
  await require("./game-menu-actions.cjs")(page,"Help");
  await page.getByRole("button", { name: "Review tutorial", exact: true }).dispatchEvent("click");
  await page.getByRole("heading", { name: "Welcome to the streets" }).waitFor();
  assert.equal(await page.evaluate(() => window.__game.paused), true);
  for (let i = 0; i < 5; i++) await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Start playing" }).click();
  assert.equal(await page.evaluate(() => window.__game.paused), false);
  assert.deepEqual(errors, []);
  console.log("PASS phone tutorial, no skip/Escape, failed-save retry, reload resume, landscape scrolling, completion into game and Help replay.");
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => {
  await browser?.close();
  if (id) {
    await pool.query("DELETE FROM properties WHERE owner_id=$1", [id]);
    await pool.query("DELETE FROM players WHERE id=$1", [id]);
  }
  await pool.end();
});
