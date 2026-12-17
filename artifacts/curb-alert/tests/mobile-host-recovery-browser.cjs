const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { chromium } = require("playwright");
let browser;
(async () => {
  browser = await chromium.launch({
    executablePath: execFileSync("which", ["chromium"], { encoding: "utf8" }).trim(),
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  const context = await browser.newContext({ viewport: { width: 402, height: 874 }, hasTouch: true });
  const gameUrl = `https://${process.env.REPLIT_DEV_DOMAIN}/?mobileHost=1`;
  const page = await context.newPage();
  await page.route(gameUrl, route => route.abort());
  await page.goto(`https://${process.env.REPLIT_EXPO_DEV_DOMAIN}`, { timeout: 120000 });
  await page.getByText("The game service did not respond.", { exact: false }).waitFor({ timeout: 60000 });
  await page.unroute(gameUrl);
  await page.getByTestId("retry-game").click();
  const frame = await (await page.locator("iframe").elementHandle()).contentFrame();
  await frame.getByPlaceholder("Your street name").waitFor({ timeout: 60000 });
  await page.getByText("Connecting to your neighborhood…").waitFor({ state: "hidden" });
  assert.equal(await page.getByTestId("retry-game").count(), 0, "no overlay intercepts input after recovery");
  await page.close();

  const returning = await context.newPage();
  await returning.addInitScript(() => localStorage.setItem("tweaker_token", "isolated-test-session"));
  const join = `https://${process.env.REPLIT_DEV_DOMAIN}/api/join`;
  await returning.route(join, route => route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"Temporary service outage"}' }));
  await returning.goto(gameUrl);
  await returning.getByRole("heading", { name: "Connection interrupted" }).waitFor();
  assert.equal(await returning.evaluate(() => localStorage.getItem("tweaker_token")), "isolated-test-session");
  await returning.unroute(join);
  await returning.route(join, route => route.fulfill({ status: 401, contentType: "application/json", body: '{"error":"Session expired"}' }));
  await returning.getByRole("button", { name: "Try again", exact: true }).click();
  await returning.getByPlaceholder("Your street name").waitFor();
  assert.equal(await returning.evaluate(() => localStorage.getItem("tweaker_token")), null);
  console.log("PASS unreachable-host retry, removed input overlay, preserved session on 503 and reauthentication on 401.");
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => browser?.close());
