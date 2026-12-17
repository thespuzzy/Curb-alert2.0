const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { Pool } = require("pg");

module.exports = async function checkVehicles(page, session, base, output) {
  await page.setViewportSize({ width: 390, height: 844 });
  // Check the real friends API through the left-hand tab, with a second real player.
  let friendId;
  try {
    const friendName = `FCheck${randomBytes(3).toString("hex")}`;
    const registration = await fetch(`${base}/api/auth/register`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: friendName, password: randomBytes(20).toString("hex"), look: {} }),
    });
    assert.equal(registration.status, 200);
    const friend = await registration.json();
    await require("./complete-tutorial.cjs")(base, friend);
    friendId = friend.id;
    friend.state.vehicleModel = "bicycle";
    const location = await page.evaluate(() => ({ x: window.__game.x + 45, y: window.__game.y }));
    const synced = await fetch(`${base}/api/sync`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: friend.token, saveVersion: friend.saveVersion, state: friend.state, inCar: true, ...location }),
    });
    assert.equal(synced.status, 200);
    await require("./game-menu-actions.cjs")(page,"Friends");
    await page.getByRole("textbox", { name: "Friend player name" }).fill(friendName);
    await page.getByRole("button", { name: "Add friend", exact: true }).click();
    await page.getByRole("button", { name: `Remove ${friendName}`, exact: true }).waitFor();
    await page.waitForFunction(id => {
      const friend = window.__game.others.get(id);
      return friend?.vehicleModel === "bicycle" && friend.friend && friend.inCar;
    }, friendId);
    await page.screenshot({ path: `${output}/friends-list.jpg` });
    await page.getByRole("button", { name: `Remove ${friendName}`, exact: true }).click();
    await page.getByText("No friends yet.", { exact: false }).waitFor();
    await page.getByRole("button", { name: "✕", exact: true }).click();
  } finally {
    if (friendId) {
      const pool = new Pool({ connectionString: process.env.DATABASE_URL });
      await pool.query("DELETE FROM friendships WHERE player_id = $1 OR friend_id = $1", [friendId]);
      await pool.query("DELETE FROM players WHERE id = $1", [friendId]);
      await pool.end();
    }
  }

  // Minimap controls and enlarged map zoom/pan remain independent of movement.
  const zoomMini = page.getByRole("button", { name: "Zoom in minimap", exact: true });
  await zoomMini.click(); await zoomMini.click(); await zoomMini.click();
  assert(await zoomMini.isDisabled());
  await page.getByRole("button", { name: "Zoom out minimap", exact: true }).click();
  await page.getByRole("button", { name: "Enlarge city map", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "CITY MAP", exact: true });
  await dialog.getByRole("button", { name: "Zoom in", exact: true }).click();
  await dialog.getByRole("img", { name: /City map at 3 times zoom/ }).waitFor();
  const map = dialog.locator("canvas");
  const box = await map.boundingBox();
  const before = await map.evaluate(c => c.toDataURL());
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 + 30, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(350);
  assert.notEqual(await map.evaluate(c => c.toDataURL()), before, "dragging changes the map view");
  await page.screenshot({ path: `${output}/zoomed-city-map.jpg` });
  await dialog.getByRole("button", { name: "Reset map to full view at 1x", exact: true }).click();
  await dialog.getByRole("img", { name: /City map at 1 times zoom/ }).waitFor();
  await dialog.getByRole("button", { name: "Close city map" }).click();

  // Prepare controlled world encounters, then use the game's actual action button.
  await page.evaluate(() => {
    const e = window.__game;
    e.x = 416; e.y = 4256; e.car = null; e.cars = []; e.npcs = [];
    e.state.stars = 0; e.state.inventory = {};
    e.cars.push(e.newCar("bicycle", e.x + 22, e.y, 0, "parked"));
  });
  await page.getByRole("button", { name: /^Steal bicycle/ }).click();
  await page.waitForFunction(() => window.__game.car?.model === "bicycle");
  await page.mouse.move(90, 720);
  await page.mouse.down();
  await page.mouse.move(145, 720, { steps: 5 });
  await page.waitForFunction(() => Math.abs(window.__game.car?.speed ?? 0) > 5);
  await page.mouse.up();
  await page.screenshot({ path: `${output}/bicycle-riding.jpg` });
  await page.evaluate(() => {
    const e = window.__game;
    e.exitCar(); e.x = 2336; e.y = 2720; e.cars = []; e.npcs = []; e.state.stars = 0;
    e.cars.push(e.newCar("sedan", e.x + 22, e.y, 0, "parked"));
  });
  await page.getByRole("button", { name: /Hotwire Sedan/ }).click();
  assert.equal(await page.evaluate(() => window.__game.hotwire), null);
  await page.getByText(/Find a screwdriver, car jiggler/).waitFor();
  await page.evaluate(() => { window.__game.state.inventory = { screwdriver: 1 }; });
  await page.getByRole("button", { name: /Hotwire Sedan/ }).click();
  await page.waitForFunction(() => window.__game.hotwire?.item === "screwdriver");
  const slow = await page.evaluate(() => window.__game.hotwire.need);
  await page.screenshot({ path: `${output}/hotwire-tools.jpg` });
  await page.evaluate(() => {
    const e = window.__game;
    e.x += 30; e.updateHotwire(0.1); e.x -= 30; e.state.inventory = { jiggler: 1 };
  });
  await page.getByRole("button", { name: /Hotwire Sedan/ }).click();
  await page.waitForFunction(() => window.__game.hotwire?.item === "jiggler");
  assert(await page.evaluate(slow => window.__game.hotwire.need < slow, slow));
  await page.evaluate(() => {
    const e = window.__game;
    e.x += 30; e.updateHotwire(0.1); e.x -= 30; e.state.inventory = { keys_sedan: 1 }; e.state.stars = 0;
  });
  await page.getByRole("button", { name: /Hotwire Sedan/ }).click();
  await page.waitForFunction(() => window.__game.car?.model === "sedan");
  assert.equal(await page.evaluate(() => window.__game.state.stars), 0, "matching keys avoid the alarm");

  await page.evaluate(() => {
    const e = window.__game, home = e.world.home;
    e.x = e.car.x = home.doorX;
    e.y = e.car.y = home.doorY + (home.doorSide === "bottom" ? 22 : -22);
    e.car.speed = 0; e.car.hp = 72; e.car.color = "#123456"; e.npcs = []; e.state.stars = 0;
    e.state.garage = [];
  });
  await page.getByRole("button", { name: /^Store vehicle in garage/ }).click();
  await page.waitForFunction(() => window.__game.state.garage.length === 1 && !window.__game.car);
  await require("./game-menu-actions.cjs")(page,"My properties");
  const garage = page.getByRole("region", { name: /Garage at Casper/ });
  await garage.getByRole("button", { name: "Retrieve", exact: true }).waitFor();
  await page.screenshot({ path: `${output}/vehicle-garage.jpg` });
  // Wait for normal autosave, then verify persistence through actual password login.
  await page.waitForTimeout(1800);
  const login = await fetch(`${base}/api/auth/login`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: session.name, password: session.testPassword }),
  });
  assert.equal(login.status, 200);
  const saved = await login.json();
  assert.equal(saved.state.garage.length, 1);
  assert.equal(saved.state.garage[0].hp, 72);
  await garage.getByRole("button", { name: "Retrieve", exact: true }).click();
  await page.waitForFunction(() => window.__game.state.garage.length === 0);
  assert(await page.evaluate(() => window.__game.cars.some(c => c.model === "sedan" && c.hp === 72 && c.color === "#123456")));
  await page.getByRole("button", { name: "✕", exact: true }).click();
  console.log("PASS: friends add/remove, minimap zoom, enlarged map zoom/pan, bicycle theft/riding, tool-gated cars, tiered hotwiring, persistent garage storage and retrieval.");
};
