// Real creator and WebGL preview; isolated UI plus normal authenticated API persistence.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { randomBytes } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { build } = require("esbuild");
const { chromium } = require("playwright");
const { Pool } = require("pg");
if (process.env.REPLIT_DEPLOYMENT === "1") throw new Error("Development fixture only");
const base = `https://${process.env.REPLIT_DEV_DOMAIN}`;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
let browser, id;
async function post(path, body) {
  const r = await fetch(`${base}${path}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  assert.equal(r.status, 200, `${path} status`);
  return r.json();
}
(async () => {
  const bundle = await build({
    stdin: {
      contents: `
        import React from "react";
        import {createRoot} from "react-dom/client";
        import CharacterCreator from "./src/components/CharacterCreator";
        import {defaultLook} from "./src/lib/game/look";
        createRoot(document.getElementById("fixture")).render(
          <CharacterCreator initial={defaultLook()} name="Preview"
            onDone={look=>{window.savedLook=look;}} />);
      `,
      loader: "tsx", resolveDir: process.cwd(),
    },
    bundle: true, write: false, format: "iife", platform: "browser",
    define: { "process.env.NODE_ENV": '"production"' },
  });
  browser = await chromium.launch({
    executablePath: execFileSync("which", ["chromium"], { encoding: "utf8" }).trim(),
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await page.goto(base);
  // Next emitted stylesheet links; Vite development injects style elements.
  await page.waitForSelector('input[placeholder="Your street name"]');
  const styles = await page.locator('link[rel="stylesheet"], style').evaluateAll(nodes =>
    nodes.map(n => n.tagName === "LINK" ? `<link rel="stylesheet" href="${n.href}">` : n.outerHTML));
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto("about:blank");
  await page.setContent(`${styles.join("")}
    <style>html,body,#fixture{height:100%;margin:0}</style><div id="fixture"></div>`);
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.waitForTimeout(100);
  assert.deepEqual(errors, [], "isolated character creator mounts without runtime errors");
  const female = page.getByRole("button", { name: "Female", exact: true });
  const male = page.getByRole("button", { name: "Male", exact: true });
  await female.click();
  assert.equal(await female.getAttribute("aria-pressed"), "true");
  assert.equal(await male.getAttribute("aria-pressed"), "false");
  await page.getByRole("button", { name: /Randomize/ }).click();
  assert.equal(await female.getAttribute("aria-pressed"), "true");
  await page.getByRole("button", { name: "SAVE LOOK", exact: true }).click();
  let look = await page.evaluate(() => window.savedLook);
  assert.equal(look.gender, "female");
  assert.equal(look.facial, "none");
  await page.getByRole("button", { name: /Hair & Face/ }).click();
  await page.getByRole("button", { name: /Long/, exact: false }).click();
  await page.getByRole("button", { name: /Hats & Gear/ }).click();
  // First None in this tab is Headwear, keeping the preview unobscured.
  await page.getByRole("button", { name: /None/ }).first().click();
  await page.getByRole("button", { name: /Body/, exact: false }).click();
  await page.getByRole("button", { name: "SAVE LOOK", exact: true }).click();
  look = await page.evaluate(() => window.savedLook);
  fs.mkdirSync("generated-artifacts/character-gender", { recursive: true });
  await page.waitForTimeout(500);
  await page.screenshot({ path: "generated-artifacts/character-gender/female-portrait.jpg" });
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: "generated-artifacts/character-gender/female-landscape.jpg" });
  await male.click();
  await page.getByRole("button", { name: "SAVE LOOK", exact: true }).click();
  assert.equal((await page.evaluate(() => window.savedLook)).gender, "male");
  assert.deepEqual(errors, []);

  const name = `Look${randomBytes(4).toString("hex")}`, password = randomBytes(16).toString("hex");
  const session = await post("/api/auth/register", { name, password, look });
  id = session.id;
  assert.equal(session.look.gender, "female");
  assert.deepEqual((await post("/api/auth/login", { name, password })).look, look);
  // Clothing/wardrobe updates preserve gender too.
  const updated = { ...look, topColor: "#2563eb" };
  await post("/api/profile", { token: session.token, look: updated });
  assert.deepEqual((await post("/api/auth/login", { name, password })).look, updated);
  console.log("PASS creator male/female toggle, randomization, real WebGL previews at phone sizes, registration, login and wardrobe persistence");
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => {
  await browser?.close();
  if (id) await pool.query("DELETE FROM players WHERE id=$1", [id]);
  await pool.end();
});
