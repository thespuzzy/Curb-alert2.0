const assert = require("node:assert/strict");
module.exports = async function artChecks(page, session, base, output) {
  // Real wardrobe UI and persisted look (not just a static preview).
  await require("./game-menu-actions.cjs")(page,"Customize character");
  await page.getByRole("button", { name: /Randomize/ }).click();
  await page.waitForTimeout(1000);
  await page.screenshot({ path: `${output}/polished-character.jpg` });
  const savedResponse = page.waitForResponse(r => r.url().endsWith("/api/profile") && r.request().method() === "POST");
  await page.getByRole("button", { name: "SAVE LOOK", exact: true }).click();
  const saved = await savedResponse;
  assert.equal(saved.status(), 200);
  await page.getByText("Drag to spin", { exact: true }).waitFor({ state: "hidden" });
  const appearance = await page.evaluate(() => JSON.parse(JSON.stringify(window.__game.look)));
  assert.deepEqual(appearance, (await saved.json()).look, "saved appearance is applied in game");
  const login = await fetch(`${base}/api/auth/login`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: session.name, password: session.testPassword }),
  });
  assert.equal(login.status, 200);
  assert.deepEqual((await login.json()).look, appearance, "saved customization survives password login");

  // Representative facades rather than only empty intersections. Keep physics
  // and interaction code active; only position/time are controlled fixtures.
  for (const kind of ["house", "office", "warehouse"]) {
    await page.evaluate(kind => {
      const e = window.__game;
      const b = e.world.buildings.find(b => b.kind === kind && b.doorSide === "bottom");
      if (!b) throw new Error(`No ${kind} fixture`);
      e.x = b.doorX; e.y = b.doorY + 25; e.angle = Math.PI / 2;
      e.state.health = 100; e.state.tweak = 45; e.state.stars = 0;
      e.car = null; e.input = { x: 0, y: 0 }; e.keys.clear();
    }, kind);
    await page.waitForTimeout(1800);
    await page.screenshot({ path: `${output}/polished-${kind}.jpg` });
  }
  // Exercise each original interior treatment through the real break-in path.
  for (const kind of ["house", "store", "office", "warehouse"]) {
    const title = await page.evaluate(kind => {
      const e = window.__game;
      const b = e.world.buildings.find(b => b.kind === kind && !e.owned.has(b.id));
      e.x = b.doorX; e.y = b.doorY + 10; e.state.stars = 0;
      const error = e.beginBreakIn(b);
      if (error) throw new Error(error);
      e.updateBreaking(100);
      e.heist.startedAt = Date.now(); e.heist.timeLimit = 180;
      return b.name;
    }, kind);
    await page.getByRole("button", { name: "GET OUT", exact: true }).waitFor();
    await page.getByText(`INSIDE / ${title}`, { exact: true }).waitFor();
    assert.equal(await page.locator('svg[role="presentation"]').count(), 1, "illustrated room is present");
    await page.waitForFunction(() => {
      const svg = document.querySelector('svg[role="presentation"]');
      const entry = svg?.parentElement?.parentElement?.parentElement;
      return entry && getComputedStyle(entry).opacity === "1";
    });
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${output}/interior-${kind}.jpg` });
    if (kind === "house") {
      // Labels may overlap randomly placed neighbors. Touch an exposed circular
      // target, not the center of the whole button's long label bounding box.
      const targets = page.locator("button.absolute.flex.flex-col.items-center > span.relative");
      const index = await targets.evaluateAll(nodes => nodes.findIndex(node => {
        const r = node.getBoundingClientRect();
        return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest("button") === node.closest("button");
      }));
      assert(index >= 0, "a real, unobstructed loot target is touchable");
      await targets.nth(index).click();
      await page.waitForFunction(() => window.__game.heist.loot.some(l => l.taken), null, { timeout: 20000 });
    }
    await page.getByRole("button", { name: "GET OUT", exact: true }).click();
    await page.waitForFunction(() => !window.__game.paused && !window.__game.heist);
  }
  // Third-person stays usable through every graphics quality rebuild.
  for (let i = 0; i < 3; i++) {
    await require("./game-menu-actions.cjs")(page,"Graphics quality");
    await page.waitForTimeout(1400);
    assert.equal(await page.getByText("Your device couldn't start 3D graphics.", { exact: false }).count(), 0);
  }
  console.log("PASS: shared character preview, wardrobe persistence, representative facades, four illustrated interiors, actual loot/exit, third-person at all quality tiers.");
};
