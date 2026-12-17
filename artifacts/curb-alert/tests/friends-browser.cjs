const { assert, base, list, send, privatePending, createUsers, cleanup } = require("./friends-support.cjs");
const { chromium } = require("playwright");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
let browser, context;
const errors = [];
async function login(u, width = 390) {
  if (context) await context.close();
  context = await browser.newContext({ viewport: { width, height: 844 } });
  context.setDefaultTimeout(60000);
  await context.addInitScript(() => {
    localStorage.setItem("tweaker_quality", "low");
    localStorage.setItem("tweaker_tips_v2", "1");
  });
  const page = await context.newPage();
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(base);
  await page.getByPlaceholder("Your street name").fill(u.name);
  await page.locator('input[type="password"]').fill(u.password);
  await page.locator("form").getByRole("button", { name: "LOG IN", exact: true }).click();
  await page.waitForFunction(() => window.__game?.time > 0);
  await require("./game-menu-actions.cjs")(page,"Friends");
  await page.getByRole("region", { name: "Friends list", exact: true }).waitFor();
  console.log(`Opened signed-in Friends panel (${width}px)`);
  return page;
}
async function main() {
  const [a, b] = await createUsers(2);
  browser = await chromium.launch({
    executablePath: execFileSync("which", ["chromium"], { encoding: "utf8" }).trim(),
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  let page = await login(a);
  await page.getByRole("textbox", { name: "Friend player name", exact: true }).fill(b.name);
  await page.getByRole("button", { name: "Send request", exact: true }).click();
  const outgoing = page.getByRole("region", { name: "Outgoing friend requests" });
  await outgoing.getByText(`${b.name} · Pending approval`, { exact: true }).waitFor();
  await send(a, b); await send(a, b);
  privatePending(await list(a), "outgoing", b);
  assert(!/Online|Downtown|Offline/.test(await outgoing.innerText()));
  assert.equal(await page.getByRole("button", { name: "Trade", exact: true }).count(), 0);
  await outgoing.getByRole("button", { name: `Cancel request to ${b.name}`, exact: true }).click();
  await outgoing.getByText("Outgoing requests (0)", { exact: true }).waitFor();
  await page.getByRole("textbox", { name: "Friend player name", exact: true }).fill(b.name);
  await page.getByRole("button", { name: "Send request", exact: true }).click();
  await outgoing.getByText(`${b.name} · Pending approval`, { exact: true }).waitFor();
  fs.mkdirSync("generated-artifacts/friends", { recursive: true });
  await page.screenshot({ path: "generated-artifacts/friends/outgoing-phone.jpg" });
  page = await login(b);
  const incoming = page.getByRole("region", { name: "Incoming friend requests" });
  await incoming.getByRole("button", { name: `Decline ${a.name}`, exact: true }).click();
  await incoming.getByText("Incoming requests (0)", { exact: true }).waitFor();
  assert.deepEqual((await list(a)).friends, []);
  await send(a, b);
  await incoming.getByRole("button", { name: `Accept ${a.name}`, exact: true }).waitFor();
  privatePending(await list(b), "incoming", a);
  await page.getByRole("checkbox", { name: "Allow trade invitations", exact: true }).uncheck();
  await page.getByText("Trade invitation preference saved", { exact: true }).waitFor();
  await page.screenshot({ path: "generated-artifacts/friends/incoming-phone.jpg" });
  await incoming.getByRole("button", { name: `Accept ${a.name}`, exact: true }).click();
  await page.getByRole("button", { name: `Remove ${a.name}`, exact: true }).waitFor();
  assert.equal((await list(b)).allowInvites, false);
  assert.equal((await list(a)).friends[0].id, b.id);
  await page.getByRole("button", { name: `Remove ${a.name}`, exact: true }).click();
  await page.getByRole("button", { name: `Remove ${a.name}`, exact: true }).waitFor({ state: "hidden" });
  await send(a, b);
  await incoming.getByRole("button", { name: `Accept ${a.name}`, exact: true }).waitFor();
  await page.getByRole("textbox", { name: "Player name to block", exact: true }).fill(a.name);
  await page.getByRole("button", { name: "Block player", exact: true }).click();
  await page.getByRole("button", { name: `Unblock ${a.name}`, exact: true }).waitFor();
  await incoming.getByText("Incoming requests (0)", { exact: true }).waitFor();
  await send(a, b, 403); await send(a, b, 403);
  assert.deepEqual((await list(a)).friends, []);
  assert.deepEqual((await list(a)).outgoing, []);
  assert.equal((await list(b)).allowInvites, false);
  await page.getByRole("button", { name: `Unblock ${a.name}`, exact: true }).click();
  await page.getByRole("button", { name: `Unblock ${a.name}`, exact: true }).waitFor({ state: "hidden" });
  await send(a, b);
  await incoming.getByRole("button", { name: `Accept ${a.name}`, exact: true }).waitFor();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({ path: "generated-artifacts/friends/incoming-desktop.jpg" });
  await incoming.getByRole("button", { name: `Accept ${a.name}`, exact: true }).click();
  await page.getByRole("button", { name: `Remove ${a.name}`, exact: true }).waitFor();
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  console.log("PASS real signed-in friend UI: phone send/cancel/decline/accept/remove/block/unblock, pending privacy, repeated blocked requests, opt-out preservation, desktop acceptance");
}
main().catch(async e => {
  console.error(e);
  fs.mkdirSync("generated-artifacts/friends", { recursive: true });
  await context?.pages()[0]?.screenshot({ path: "generated-artifacts/friends/failure.jpg" }).catch(() => {});
  process.exitCode = 1;
}).finally(async () => {
  await browser?.close();
  await cleanup();
});
