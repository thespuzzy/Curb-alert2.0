const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const { chromium } = require("playwright");
const { Pool } = require("pg");
require("./game-fixtures.cjs");
const { defaultState } = require("../src/lib/game/types.ts");
if (process.env.REPLIT_DEPLOYMENT === "1") throw new Error("Development fixtures only.");
const base = process.env.REPLIT_DEV_DOMAIN ? `https://${process.env.REPLIT_DEV_DOMAIN}` : "http://127.0.0.1:5000";
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const users = [], errors = [], contexts = [];
let browser;
async function post(path, body) {
  const r = await fetch(`${base}/api/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json();
  assert.equal(r.status, 200, `${path}: ${d.error ?? ""}`);
  return d;
}
async function main() {
  for (let i = 0; i < 2; i++) {
    const password = randomBytes(16).toString("hex");
    const u = await post("auth/register", { name: `Swap${randomBytes(4).toString("hex")}`, password, look: {} });
    users.push({ ...u, password });
    await require("./complete-tutorial.cjs")(base, u);
    const s = await post("join", { token: u.token });
    await pool.query("UPDATE players SET state=$1 WHERE id=$2", [
      { ...defaultState(), inventory: i === 0 ? { phone: 3, food_apple: 1 } : { copper: 3 }, _saveVersion: s.saveVersion + 1 }, u.id,
    ]);
  }
  await post("friends", { token: users[0].token, name: users[1].name });
  const pending = await (await fetch(`${base}/api/friends?token=${encodeURIComponent(users[1].token)}`)).json();
  const accepted = await fetch(`${base}/api/friends`, { method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: users[1].token, action: "accept", requestId: pending.incoming[0].id }) });
  assert.equal(accepted.status, 200, "recipient approves friendship before trading");
  browser = await chromium.launch({
    executablePath: execFileSync("which", ["chromium"], { encoding: "utf8" }).trim(), headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"],
  });
  const pages = [];
  for (const u of users) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    context.setDefaultTimeout(120000);
    contexts.push(context);
    await context.addInitScript(() => {
      localStorage.setItem("tweaker_quality", "low");
      localStorage.setItem("tweaker_tips_v2", "1");
      // Two SwiftShader worlds can block the main thread during shader startup.
      // Extend only the harness's request deadline; production safety is unchanged.
      const timeout = AbortSignal.timeout.bind(AbortSignal);
      AbortSignal.timeout = ms => timeout(Math.max(ms, 120000));
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = callback => raf(time => {
        // Social panels pause gameplay. Avoid rendering their covered software
        // WebGL scene at full speed while the other signed-in player is loading.
        if (document.querySelector('[aria-label="Player trading"]')) {
          setTimeout(() => callback(performance.now()), 250);
        } else callback(time);
      });
    });
    const page = await context.newPage();
    pages.push(page);
    page.on("pageerror", e => errors.push(e.message));
    page.on("response", async r => {
      if (/\/api\/(sync|trade)$/.test(r.url()) && r.status() >= 400) {
        const d = await r.json().catch(() => ({}));
        console.error(`Browser ${r.status()}: ${d.code ?? ""} ${d.error ?? ""}`);
      }
    });
    await page.goto(base);
    await page.getByPlaceholder("Your street name").fill(u.name);
    await page.locator('input[type="password"]').fill(u.password);
    await page.locator("form").getByRole("button", { name: "LOG IN", exact: true }).click();
    await page.waitForFunction(() => window.__game?.time > 0, null, { timeout: 60000 });
    try { await require("./game-menu-actions.cjs")(page,"Friends"); }
    catch (error) {
      console.error("Blocking screen:", await page.locator(".z-50").allTextContents());
      throw error;
    }
    await page.getByRole("heading", { name: "Item trade", exact: true }).waitFor();
  }
  const [a, b] = pages;
  const panelA = a.getByRole("region", { name: "Player trading" });
  const panelB = b.getByRole("region", { name: "Player trading" });
  await panelA.getByRole("button", { name: "Trade history", exact: true }).click();
  await panelA.getByText("No completed trades yet", { exact: true }).waitFor();
  await panelA.getByRole("button", { name: "Close history", exact: true }).click();
  const selectTarget = async () => {
    await panelA.getByRole("combobox", { name: "Choose an online friend" }).selectOption(String(users[1].id));
    await panelA.getByRole("button", { name: "Invite to trade", exact: true }).click();
    await panelB.getByRole("button", { name: "Accept", exact: true }).waitFor({ timeout: 20000 });
  };
  await selectTarget();
  await panelB.getByRole("button", { name: "Decline", exact: true }).click();
  await panelA.getByText("Trade cancelled.", { exact: true }).waitFor({ timeout: 20000 });
  await panelA.getByRole("combobox", { name: "Choose an online friend" }).selectOption(String(users[1].id));
  await panelA.getByRole("button", { name: "Invite to trade", exact: true }).click();
  await panelA.getByRole("alert").filter({ hasText: /longer waits after declines/ }).waitFor();
  // A successful background poll must not erase the rejection explanation.
  await a.waitForTimeout(3500);
  assert.match(await panelA.getByRole("alert").innerText(), /longer waits after declines/);
  await b.getByRole("checkbox", { name: "Allow trade invitations", exact: true }).uncheck();
  await b.getByText("Trade invitation preference saved", { exact: true }).waitFor();
  const preferences = await (await fetch(`${base}/api/friends?token=${encodeURIComponent(users[1].token)}`)).json();
  assert.equal(preferences.allowInvites, false);
  await panelA.getByRole("combobox", { name: "Choose an online friend" }).selectOption(String(users[1].id));
  await panelA.getByRole("button", { name: "Invite to trade", exact: true }).click();
  await panelA.getByRole("alert").filter({ hasText: /not accepting/ }).waitFor();
  await b.getByRole("checkbox", { name: "Allow trade invitations", exact: true }).check();
  await b.getByText("Trade invitation preference saved", { exact: true }).waitFor();
  await b.getByRole("textbox", { name: "Player name to block", exact: true }).fill(users[0].name);
  await b.getByRole("button", { name: "Block player", exact: true }).click();
  await b.getByRole("button", { name: `Unblock ${users[0].name}`, exact: true }).waitFor();
  await panelA.getByRole("combobox", { name: "Choose an online friend" }).selectOption(String(users[1].id));
  await panelA.getByRole("button", { name: "Invite to trade", exact: true }).click();
  await panelA.getByRole("alert").filter({ hasText: /blocked/ }).waitFor();
  fs.mkdirSync("generated-artifacts/trading", { recursive: true });
  await b.screenshot({ path: "generated-artifacts/trading/privacy-phone.jpg" });
  assert(await b.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await b.getByRole("button", { name: `Unblock ${users[0].name}`, exact: true }).click();
  await b.getByRole("button", { name: `Unblock ${users[0].name}`, exact: true }).waitFor({ state: "hidden" });
  // Advance fixture cooldowns, not production behavior, before the transfer flow.
  await pool.query(`UPDATE players SET state=jsonb_set(jsonb_set(state,'{_tradeSafety,sent}','[]'),
    '{_tradeSafety,declines}','{}') WHERE id=$1`, [users[0].id]);
  await selectTarget();
  await panelB.getByRole("button", { name: "Block player", exact: true }).click();
  await panelB.getByText("Trade cancelled.", { exact: true }).waitFor();
  await panelA.getByText("Trade cancelled.", { exact: true }).waitFor();
  await b.getByRole("button", { name: `Unblock ${users[0].name}`, exact: true }).click();
  await b.getByRole("button", { name: `Unblock ${users[0].name}`, exact: true }).waitFor({ state: "hidden" });
  await pool.query(`UPDATE players SET state=jsonb_set(state,'{_tradeSafety,sent}','[]') WHERE id=$1`, [users[0].id]);
  console.log("PASS phone controls: durable opt-out, block/unblock by name, and persistent rejection messages");
  await selectTarget();
  await panelB.getByRole("button", { name: "Accept", exact: true }).click();
  await panelA.getByRole("spinbutton", { name: "Offer Cracked Phone, maximum 3", exact: true }).fill("2");
  assert.equal(await panelA.getByRole("spinbutton", { name: /apple/i }).count(), 0, "food is excluded");
  await panelA.getByRole("button", { name: "Save offer", exact: true }).click();
  await panelB.getByText("Cracked Phone", { exact: true }).waitFor();
  await panelB.getByRole("spinbutton", { name: "Offer Copper Wire, maximum 3", exact: true }).fill("1");
  await panelB.getByRole("button", { name: "Save offer", exact: true }).click();
  // Wait for the published peer offer, not merely a locally enabled button.
  await panelA.getByText("Copper Wire", { exact: true }).waitFor();
  await panelA.getByRole("button", { name: "Confirm this offer", exact: true }).click();
  await panelB.getByText("Confirmed", { exact: true }).waitFor({ timeout: 15000 });
  await panelB.getByRole("spinbutton", { name: "Offer Copper Wire, maximum 3", exact: true }).fill("2");
  assert.equal(await panelB.getByRole("button", { name: "Confirm this offer", exact: true }).isDisabled(), true, "unsaved edits cannot be confirmed");
  await panelB.getByRole("button", { name: "Save offer", exact: true }).click();
  await panelA.getByRole("button", { name: "Confirm this offer", exact: true }).waitFor({ state: "visible" });
  await a.waitForFunction(() => !window.__game.saves.blocked);
  await panelA.getByRole("button", { name: "Confirm this offer", exact: true }).waitFor();
  // Poll until the exact revision's confirmation was reset.
  await a.waitForFunction(() => {
    const region = document.querySelector('[aria-label="Player trading"]');
    return [...region.querySelectorAll("button")].some(b => b.textContent.trim() === "Confirm this offer" && !b.disabled);
  });
  fs.mkdirSync("generated-artifacts/trading", { recursive: true });
  await a.screenshot({ path: "generated-artifacts/trading/offers-phone.jpg" });
  assert(await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await panelA.getByRole("button", { name: "Confirm this offer", exact: true }).click();
  await panelB.getByRole("button", { name: "Confirm this offer", exact: true }).click();
  await a.getByText("Trade completed. Reload to load your new inventory safely.", { exact: true }).waitFor({ timeout: 20000 });
  await b.getByText("Trade completed. Reload to load your new inventory safely.", { exact: true }).waitFor({ timeout: 20000 });
  const sa = await post("join", { token: users[0].token }), sb = await post("join", { token: users[1].token });
  assert.deepEqual(sa.state.inventory, { phone: 1, food_apple: 1, copper: 2 });
  assert.deepEqual(sb.state.inventory, { copper: 1, phone: 2 });
  await a.screenshot({ path: "generated-artifacts/trading/completed-phone.jpg" });
  // Reload after completion must start from committed inventory, without looping.
  // The peer's UI and authoritative inventory have already been verified; release
  // that software WebGL context before compiling a third scene for the reload.
  await b.close();
  await a.reload();
  await a.getByRole("button", { name: /PLAY/ }).click();
  await a.waitForFunction(() => window.__game?.state.inventory.copper === 2, null, { timeout: 120000 });
  await require("./game-menu-actions.cjs")(a,"Friends");
  await a.getByText("Your inventory includes this completed trade.", { exact: true }).waitFor();
  assert.equal(await a.evaluate(() => window.__game.saves.blocked), false);

  // Exercise the real signed-in history, including a recoverable read failure.
  let failHistory = true;
  await a.route("**/api/trade", async route => {
    const body = route.request().postDataJSON();
    if (body.action === "history" && failHistory) {
      failHistory = false;
      return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "History connection interrupted. Try again." }) });
    }
    return route.continue();
  });
  await panelA.getByRole("button", { name: "Trade history", exact: true }).click();
  const historyPanel = a.getByRole("region", { name: "Completed trades", exact: true });
  await historyPanel.getByRole("alert").filter({ hasText: /connection interrupted/ }).waitFor();
  await historyPanel.getByRole("button", { name: "Try again", exact: true }).click();
  await historyPanel.getByRole("heading", { name: `Trade with ${users[1].name}`, exact: true }).waitFor();
  const actualReceipt = historyPanel.getByRole("list", { name: "Completed trade receipts" }).locator(":scope > li");
  assert.equal(await actualReceipt.count(), 1);
  assert.match(await actualReceipt.innerText(), /You sent[\s\S]*Cracked Phone[\s\S]*×2/i);
  assert.match(await actualReceipt.innerText(), /You received[\s\S]*Copper Wire[\s\S]*×2/i);
  assert(await actualReceipt.locator("time").getAttribute("datetime"));
  await a.screenshot({ path: "generated-artifacts/trading/history-phone.jpg" });
  assert(await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  // Only the test account is modified: retain its real receipt, seed older gift
  // receipts, and replace the latest trade to verify history is independent.
  const { rows: [raw] } = await pool.query("SELECT state FROM players WHERE id=$1", [users[0].id]);
  const real = raw.state._tradeHistory[0];
  const older = Array.from({ length: 21 }, (_, i) => ({ ...real, id: `browser-older-${i}`,
    completedAt: real.completedAt - (i + 1) * 60000, sent: {}, received: { phone: 1 } }));
  await pool.query(`UPDATE players SET state=jsonb_set(jsonb_set(state,'{_tradeHistory}',$1::jsonb),'{_trade}','null') WHERE id=$2`,
    [JSON.stringify([real, ...older]), users[0].id]);
  await historyPanel.getByRole("button", { name: "Refresh", exact: true }).click();
  await a.waitForFunction(() => document.querySelectorAll('[aria-label="Completed trade receipts"] > li').length === 20);
  await historyPanel.getByRole("button", { name: "Load older receipts", exact: true }).click();
  await a.waitForFunction(() => document.querySelectorAll('[aria-label="Completed trade receipts"] > li').length === 22);
  assert.equal(await historyPanel.getByRole("button", { name: "Load older receipts", exact: true }).count(), 0);
  await historyPanel.getByText("Nothing sent — this was a gift to you.", { exact: true }).first().waitFor();
  assert.equal(await a.evaluate(() => window.__game.saves.blocked), false, "history never adopts another revision or triggers reload");
  await a.setViewportSize({ width: 1280, height: 850 });
  await a.screenshot({ path: "generated-artifacts/trading/history-desktop.jpg" });
  assert.deepEqual(errors, []);
  console.log("PASS two signed-in phone clients: select/invite/decline, both offers, dirty-offer protection, changed confirmations, atomic completion and safe reload; desktop layout");
}
main().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => {
  for (const context of contexts) await context.close().catch(() => {});
  if (browser) await browser.close();
  const ids = users.map(u => u.id);
  if (ids.length) {
    await pool.query("DELETE FROM friendships WHERE player_id=ANY($1::int[]) OR friend_id=ANY($1::int[])", [ids]);
    await pool.query("DELETE FROM players WHERE id=ANY($1::int[])", [ids]);
  }
  await pool.end();
});
