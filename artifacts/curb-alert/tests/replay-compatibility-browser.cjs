const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { chromium } = require("playwright");
const { Pool } = require("pg");
const base = process.env.REPLIT_DEV_DOMAIN ? `https://${process.env.REPLIT_DEV_DOMAIN}` : "http://127.0.0.1:5000";
let browser, id;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function main() {
  const r = await fetch(`${base}/api/auth/register`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: `Compat${randomBytes(4).toString("hex")}`,
      password: randomBytes(20).toString("hex"), look: {} }),
  });
  assert.equal(r.status, 200);
  const session = await r.json();
  await require("./complete-tutorial.cjs")(base, session);
  id = session.id;
  browser = await chromium.launch({
    executablePath: execFileSync("which", ["chromium"], { encoding: "utf8" }).trim(),
    headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader", "--disable-background-timer-throttling", "--disable-renderer-backgrounding"],
  });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(token => {
    localStorage.setItem("tweaker_token", token);
    localStorage.setItem("tweaker_quality", "low");
    localStorage.setItem("tweaker_tips_v2", "1");
  }, session.token);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  let requests = 0;
  // Send an old bundle's wire version to the real server; do not mock a success
  // or bypass authentication/authoritative replay.
  await page.route("**/api/sync", async route => {
    requests++;
    const body = route.request().postDataJSON();
    await route.continue({ postData: JSON.stringify({ ...body, replayVersion: { protocol: 1, rules: 0 } }) });
  });
  await page.goto(base);
  await page.getByRole("button", { name: /PLAY/ }).click();
  await page.getByRole("heading", { name: "RELOAD REQUIRED" }).waitFor();
  await page.getByText("The gameplay version has changed.", { exact: false }).waitFor();
  assert.equal(await page.evaluate(() => window.__game.paused), true);
  assert.equal(requests, 1);
  const before = (await pool.query("SELECT state FROM players WHERE id=$1", [id])).rows[0].state;
  assert.equal(before._saveVersion, undefined, "incompatible request did not commit");
  await page.unroute("**/api/sync");
  const saved = page.waitForResponse(res => res.url().endsWith("/api/sync") && res.status() === 200);
  await page.getByRole("button", { name: "RELOAD LATEST SAVE" }).click();
  await page.getByRole("button", { name: /PLAY/ }).click();
  await saved;
  assert.ok((await pool.query("SELECT state FROM players WHERE id=$1", [id])).rows[0].state._saveVersion > 0);
  // Tear down the running game before installing a trusted unknown-format DB
  // fixture; no previous tab may race this intentionally incompatible save.
  await page.close();
  const raw = (await pool.query("SELECT state FROM players WHERE id=$1", [id])).rows[0].state;
  raw._simulation.runtimeVersion = 999;
  await pool.query("UPDATE players SET state=$1 WHERE id=$2", [raw, id]);
  const badSave = (await pool.query("SELECT * FROM players WHERE id=$1", [id])).rows[0];
  const blocked = await context.newPage();
  blocked.on("pageerror", error => errors.push(error.message));
  await blocked.goto(base);
  await blocked.getByRole("heading", { name: "Game update required" }).waitFor();
  await blocked.getByText("This saved game needs a compatible game server.", { exact: false }).waitFor();
  assert.equal(await blocked.evaluate(() => localStorage.getItem("tweaker_token")), session.token);
  assert.deepEqual((await pool.query("SELECT * FROM players WHERE id=$1", [id])).rows[0], badSave);
  await blocked.close();
  // A bundle can also encounter a newer session immediately after an update.
  const newer = await context.newPage();
  await newer.route("**/api/join", route => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({ ...session, simulation: {
      ...session.simulation, replayVersion: { protocol: 1, rules: 999 },
    } }),
  }));
  await newer.goto(base);
  await newer.getByRole("heading", { name: "Game update required" }).waitFor();
  assert.equal(await newer.evaluate(() => localStorage.getItem("tweaker_token")), session.token);
  assert.deepEqual(errors, []);
  console.log("PASS old-client reload dialog, fresh-build recovery, incompatible-save screen and retained device credential.");
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await browser?.close();
  if (id) await pool.query("DELETE FROM players WHERE id=$1", [id]);
  await pool.end();
});
