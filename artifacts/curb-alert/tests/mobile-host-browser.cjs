// Real browser-hosted game checks. This does NOT emulate WKWebView or Android WebView.
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const { chromium } = require("playwright");
const { Pool } = require("pg");
const base = `https://${process.env.REPLIT_DEV_DOMAIN}`;
const mobile = `https://${process.env.REPLIT_EXPO_DEV_DOMAIN}`;
const output = "generated-artifacts/mobile-host";
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
let browser;
const players = [];

async function main() {
  fs.mkdirSync(output, { recursive: true });
  browser = await chromium.launch({
    executablePath: execFileSync("which", ["chromium"], { encoding: "utf8" }).trim(),
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--disable-background-timer-throttling", "--disable-renderer-backgrounding"],
  });
  const context = await browser.newContext({ viewport: { width: 402, height: 874 }, hasTouch: true });
  // Preferences are initialized before any app scripts, as on a returning device.
  await context.addInitScript(() => {
    localStorage.setItem("tweaker_quality", "low");
    localStorage.setItem("tweaker_tips_v2", "1");
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(mobile, { waitUntil: "domcontentloaded", timeout: 120000 });
  const iframe = page.locator('iframe[title="Curb Alert live game"]');
  await iframe.waitFor();
  const game = await (await iframe.elementHandle()).contentFrame();
  await game.getByPlaceholder("Your street name").waitFor({ timeout: 120000 });
  await page.getByText("Connecting to your neighborhood…").waitFor({ state: "hidden" });
  assert.equal(await game.evaluate(() => getComputedStyle(document.body).backgroundColor), "oklch(0.141 0.005 285.823)");

  // Register through the real phone UI, including selecting the female character.
  const name = `Mobile${randomBytes(3).toString("hex")}`;
  const password = randomBytes(16).toString("hex");
  await game.getByRole("button", { name: "NEW PLAYER", exact: true }).click();
  await game.getByPlaceholder("e.g. Scratchy Steve").fill(name);
  await game.getByPlaceholder("At least 6 characters").fill(password);
  await game.locator('input[type="password"]').nth(1).fill(password);
  await game.locator('form button[type="submit"]').click();
  await game.getByRole("button", { name: "Female", exact: true }).click();
  const registered = page.waitForResponse(r => r.url().endsWith("/api/auth/register") && r.status() === 200);
  await game.getByRole("button", { name: /Hit the streets/i }).click();
  const session = await (await registered).json();
  players.push(session.id);
  assert.equal(session.look.gender, "female");
  await game.getByRole("heading", { name: "Welcome to the streets" }).waitFor();
  assert.equal(await game.getByRole("button", { name: /skip/i }).count(), 0);
  for (let step = 0; step < 5; step++) await game.getByRole("button", { name: "Next", exact: true }).click();
  await game.getByRole("button", { name: "Start playing", exact: true }).click();
  await game.getByRole("button", { name: "Menu", exact: true }).waitFor({ timeout: 120000 });
  await game.waitForFunction(() => window.__game?.time > 0.5, null, { timeout: 90000 });
  const canvas = game.locator("canvas").first();
  assert(await canvas.isVisible(), "real Three.js canvas");
  assert(await game.evaluate(() => window.__game.renderer || document.querySelector("canvas")?.width > 0));

  // A host state change pauses time, clears inputs, and resumes the same writer.
  await game.evaluate(() => { window.__originalMobileEngine = window.__game; });
  await page.evaluate(() => {
    const frame = document.querySelector("iframe");
    frame.contentWindow.postMessage({ type: "curb-alert-host-state", active: false }, new URL(frame.src).origin);
  });
  await page.waitForTimeout(300);
  const stopped = await game.evaluate(() => window.__game.time);
  await page.waitForTimeout(700);
  assert.equal(await game.evaluate(() => window.__game.time), stopped);
  await page.evaluate(() => {
    const frame = document.querySelector("iframe");
    frame.contentWindow.postMessage({ type: "curb-alert-host-state", active: true }, new URL(frame.src).origin);
  });
  await game.waitForFunction(t => window.__game.time > t, stopped, { timeout: 60000 });
  assert(await game.evaluate(() => window.__game === window.__originalMobileEngine), "no duplicate engine on resume");

  // Exercise actual multitouch at positions including the iframe/safe-area offset.
  const cdp = await context.newCDPSession(page);
  const moveZone = await game.getByTestId("movement-joystick").boundingBox();
  const moveBox = { x: moveZone.x + 30, y: moveZone.y + moveZone.height - 150, width: 110, height: 110 };
  const lookBox = await game.getByRole("button", { name: "Camera joystick", exact: true }).boundingBox();
  const points = [
    { id: 1, x: moveBox.x + moveBox.width / 2, y: moveBox.y + moveBox.height / 2 },
    { id: 2, x: lookBox.x + lookBox.width / 2, y: lookBox.y + lookBox.height / 2 },
  ];
  const touch = (type, p) => cdp.send("Input.dispatchTouchEvent", {
    type, touchPoints: p.map(v => ({ ...v, radiusX: 3, radiusY: 3, force: 1 })),
  });
  await touch("touchStart", points);
  await touch("touchMove", points.map(p => ({ ...p, x: p.x + (p.id === 2 ? 22 : 0), y: p.y - (p.id === 1 ? 25 : 0) })));
  await game.waitForFunction(() => Math.hypot(window.__game.input.x, window.__game.input.y) > 0, null, { timeout: 60000 });
  await touch("touchEnd", []);

  // Both camera modes, all graphics tiers, the map and orientation remain real game UI.
  await require("./game-menu-actions.cjs")(game, /^Camera view/);
  assert.equal(await game.evaluate(() => localStorage.getItem("tweaker_perspective")), "first");
  await require("./game-menu-actions.cjs")(game, /^Camera view/);
  for (const tier of ["medium", "high", "low"]) {
    await require("./game-menu-actions.cjs")(game, "Graphics quality");
    await game.waitForFunction(expected => localStorage.getItem("tweaker_quality") === expected, tier);
    await game.waitForTimeout(1200);
  }
  await game.getByRole("button", { name: "Enlarge city map" }).click();
  await page.setViewportSize({ width: 874, height: 402 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${output}/landscape.jpg` });
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 402, height: 874 });
  await page.screenshot({ path: `${output}/game.jpg` });

  // Wait for a confirmed normal save before reload; never rebase a stale snapshot.
  await page.waitForResponse(r => r.url().endsWith("/api/sync") && r.status() === 200, { timeout: 60000 });
  await page.reload();
  const restored = await (await page.locator("iframe").elementHandle()).contentFrame();
  await restored.getByRole("button", { name: /PLAY/ }).click({ timeout: 120000 });
  await restored.getByRole("button", { name: "Menu", exact: true }).waitFor({ timeout: 90000 });
  assert.equal(await restored.evaluate(() => window.__game.state.tutorialStep), undefined); // tutorial is server-owned, not a gameplay counter
  const token = await restored.evaluate(() => localStorage.getItem("tweaker_token"));
  const joined = await fetch(`${base}/api/join`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) });
  assert.equal(joined.status, 200);
  assert.equal((await joined.json()).tutorialStep, 6);

  // A second normal account verifies male creation through the same service.
  const maleResponse = await fetch(`${base}/api/auth/register`, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: `Male${randomBytes(3).toString("hex")}`, password, look: { gender: "male" } }) });
  assert.equal(maleResponse.status, 200);
  const male = await maleResponse.json(); players.push(male.id);
  assert.equal(male.look.gender, "male");
  assert.deepEqual(errors, []);
  console.log("PASS mobile browser host: identity, signup/female creator, required tutorial, WebGL, simultaneous movement/look, lifecycle/same writer, camera views, graphics tiers, map/orientation and returning save; male service creation.");
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await browser?.close();
  for (const id of players) {
    await pool.query("DELETE FROM properties WHERE owner_id=$1", [id]);
    await pool.query("DELETE FROM players WHERE id=$1", [id]);
  }
  await pool.end();
});
