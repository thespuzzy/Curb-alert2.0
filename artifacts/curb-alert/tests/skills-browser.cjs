const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { chromium } = require("playwright");
const { Pool } = require("pg");
const fs = require("node:fs");
if (process.env.REPLIT_DEPLOYMENT === "1") throw new Error("Development fixtures only");
const base = `https://${process.env.REPLIT_DEV_DOMAIN}`;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
let browser, id;
(async () => {
  const name = `View${randomBytes(4).toString("hex")}`, password = randomBytes(16).toString("hex");
  const r = await fetch(`${base}/api/auth/register`, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, password, look: {} }) });
  assert.equal(r.status, 200); const s = await r.json(); id = s.id;
  await require("./complete-tutorial.cjs")(base, s);
  // Trusted persistent fixture, never a browser-side XP grant.
  const skills = { scavenging: 2500, lockpicking: 10000, hotwiring: 450, driving: 0, fitness: 110, stealth: 99 };
  await pool.query("UPDATE players SET state=state || $1::jsonb WHERE id=$2", [{ skills }, id]);
  browser = await chromium.launch({ executablePath: execFileSync("which", ["chromium"], { encoding: "utf8" }).trim(),
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await context.addInitScript(() => localStorage.setItem("tweaker_quality", "low"));
  const page = await context.newPage(), errors = [], saveErrors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("response", r => { if (r.url().endsWith("/api/sync") && r.status() !== 200) saveErrors.push(r.status()); });
  await page.goto(base);
  await page.getByPlaceholder("Your street name").fill(name);
  await page.locator("input[type=password]").fill(password);
  await page.locator("form").getByRole("button", { name: "LOG IN", exact: true }).click();
  await page.getByRole("button", { name: "Menu", exact: true }).waitFor({ timeout: 60000 });
  await require("./game-menu-actions.cjs")(page,"Skills");
  await page.getByRole("heading", { name: "Street skills", exact: true }).waitFor();
  for (const name of ["Scavenging", "Lockpicking", "Hotwiring", "Driving", "Fitness", "Stealth"]) {
    await page.getByRole("heading", { name, exact: true }).waitFor();
  }
  assert.equal(await page.getByRole("progressbar").count(), 6);
  const capped = page.getByRole("progressbar", { name: "Lockpicking progress to maximum level" });
  assert.equal(await capped.getAttribute("aria-valuenow"), "100");
  const scav = page.locator("article").filter({ has: page.getByRole("heading", { name: "Scavenging", exact: true }) });
  assert.match(await scav.innerText(), /2,500/); assert.match(await scav.innerText(), /5.0%/);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  fs.mkdirSync("generated-artifacts/skills", { recursive: true });
  await page.screenshot({ path: "generated-artifacts/skills/portrait.jpg" });
  await page.getByRole("heading", { name: "Stealth", exact: true }).scrollIntoViewIfNeeded();
  assert(await page.getByRole("heading", { name: "Stealth", exact: true }).isVisible());
  await page.setViewportSize({ width: 844, height: 390 });
  await page.getByRole("heading", { name: "Stealth", exact: true }).scrollIntoViewIfNeeded();
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: "generated-artifacts/skills/landscape.jpg" });
  // Close the actual sheet and reopen through normal navigation.
  await page.getByRole("button", { name: "✕", exact: true }).click();
  await require("./game-menu-actions.cjs")(page,"Skills");
  await page.getByRole("heading", { name: "Street skills", exact: true }).waitFor();
  await page.getByRole("button", { name: "✕", exact: true }).click();
  // The Next development indicator covers the bottom menu item in landscape;
  // use portrait for Help without bypassing normal pointer hit testing.
  await page.setViewportSize({ width: 390, height: 844 });
  await require("./game-menu-actions.cjs")(page,"Help");
  await page.getByText(/Open Skills to see Scavenging/).waitFor();
  assert.deepEqual(errors, []);
  assert.deepEqual(saveErrors, [], "real saves must remain compatible while using the Skills UI");
  console.log("PASS real login, Skills navigation, six live skill records, progress/MAX/bonus, portrait/landscape scrolling, close/reopen, Help and error-free saving.");
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => {
  await browser?.close();
  if (id) {
    await pool.query("DELETE FROM properties WHERE owner_id=$1", [id]);
    await pool.query("DELETE FROM players WHERE id=$1", [id]);
  }
  await pool.end();
});
