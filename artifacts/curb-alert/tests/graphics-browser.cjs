const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const { chromium } = require("playwright");
const { Pool } = require("pg");

// Real login, repeatable camera/daylight scenes; never bypasses authentication.
const base = process.env.REPLIT_DEV_DOMAIN ? `https://${process.env.REPLIT_DEV_DOMAIN}` : "http://127.0.0.1:5000";
const tag = process.env.GRAPHICS_TAG || "after";
const output = `generated-artifacts/graphics/${tag}`;
async function main() {
  let browser, id;
  const errors = [], measurements = [];
  fs.mkdirSync(output, { recursive: true });
  try {
    const name = `Art${randomBytes(4).toString("hex")}`;
    const password = randomBytes(20).toString("hex");
    const response = await fetch(`${base}/api/auth/register`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, password, look: {} }),
    });
    assert.equal(response.status, 200);
    const session = await response.json();
    await require("./complete-tutorial.cjs")(base, session);
    id = session.id;
    browser = await chromium.launch({
      executablePath: execFileSync("which", ["chromium"], { encoding: "utf8" }).trim(),
      args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    });
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
    await context.addInitScript(() => {
      localStorage.setItem("tweaker_quality", "medium");
      localStorage.setItem("tweaker_cam", "close");
      localStorage.setItem("tweaker_tips_v2", "1");
      const original = Date.now;
      window.__artClock = 0;
      Date.now = () => original() + window.__artClock;
    });
    const page = await context.newPage();
    page.on("pageerror", e => { errors.push(e.message); console.error(e.message); });
    page.on("console", m => { if (m.type() === "error" && !m.text().includes("404")) { errors.push(m.text()); console.error(m.text()); } });
    await page.goto(base, { waitUntil: "networkidle" });
    await page.getByPlaceholder("Your street name").fill(name);
    await page.locator('input[type="password"]').fill(password);
    await page.locator('form button[type="submit"]').click();
    await page.getByRole("button", { name: "Enlarge city map" }).waitFor({ timeout: 90000 });
    try {
      await page.waitForFunction(() => window.__game?.time > 1, null, { timeout: 90000 });
    } catch (e) {
      await page.screenshot({ path: `${output}/failure.jpg` });
      console.error(await page.evaluate(() => ({ time: window.__game?.time, text: document.body.innerText })));
      throw e;
    }
    for (const scene of process.env.GRAPHICS_CHARACTER_ONLY ? [] : [
      { name: "suburb-day", x: 416, y: 4256, phase: .5 },
      { name: "downtown-day", x: 2336, y: 2720, phase: .5 },
      { name: "downtown-night", x: 2336, y: 2720, phase: 0 },
      { name: "industrial-day", x: 4256, y: 416, phase: .5 },
    ]) {
      await page.evaluate(s => {
        const e = window.__game; e.x = s.x; e.y = s.y; e.angle = Math.PI / 2;
        e.state.stars = 0; e.state.health = 100; e.state.tweak = 45;
        const real = Date.now() - window.__artClock;
        window.__artClock = Math.floor(real / 1440000) * 1440000 + s.phase * 1440000 - real;
      }, scene);
      await page.waitForTimeout(2500);
      const perf = await page.evaluate(() => new Promise(resolve => {
        const samples = []; let last = performance.now();
        const frame = now => {
          samples.push(now - last); last = now;
          if (samples.length < 24) return requestAnimationFrame(frame);
          samples.sort((a, b) => a - b);
          resolve({ medianFrameMs: samples[12], p95FrameMs: samples[22],
            fps: 1000 / (samples.reduce((a, b) => a + b, 0) / samples.length) });
        };
        requestAnimationFrame(frame);
      }));
      measurements.push({ scene: scene.name, quality: "medium", viewport: "390x844", ...perf });
      await page.screenshot({ path: `${output}/${scene.name}.jpg` });
    }
    await require("./game-menu-actions.cjs")(page,"Customize character");
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${output}/character.jpg` });
    if (process.env.GRAPHICS_CHARACTER_ONLY) {
      for (const build of ["Average", "Chunky"]) {
        await page.getByRole("button", { name: new RegExp(build) }).click();
        await page.waitForTimeout(700);
        await page.screenshot({ path: `${output}/character-${build.toLowerCase()}.jpg` });
      }
    }
    assert.deepEqual(errors, [], "no JavaScript or WebGL errors");
    if (measurements.length) fs.writeFileSync(`${output}/performance.json`, JSON.stringify({
      renderer: "Nix Chromium / SwiftShader software WebGL; not physical-device FPS",
      measurements,
    }, null, 2));
    console.log(JSON.stringify(measurements, null, 2));
  } finally {
    await browser?.close();
    if (id) {
      const pool = new Pool({ connectionString: process.env.DATABASE_URL });
      try { await pool.query("DELETE FROM players WHERE id = $1", [id]); }
      finally { await pool.end(); }
    }
  }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
