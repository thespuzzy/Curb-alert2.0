const test = require("node:test");
const assert = require("node:assert/strict");
const { gameEndpoint, navigationPolicy, blockedExternalMessage, lifecycleScript } = require("../lib/game-host.ts");

test("release URL is explicit HTTPS and never a workspace fallback", () => {
  for (const value of [undefined, "", "http://game.example", "https://user:pass@game.example", "https://app.replit.dev", "https://localhost"]) {
    assert.throws(() => gameEndpoint(value, false));
  }
  assert.equal(gameEndpoint("https://game.example/?token=not-kept#fragment", false), "https://game.example/?mobileHost=1");
  assert.equal(gameEndpoint("https://preview.replit.dev/", true), "https://preview.replit.dev/?mobileHost=1");
});

test("only the exact trusted origin stays in the game; external destinations can be safely blocked", () => {
  const base = "https://game.example/?mobileHost=1";
  for (const value of ["https://game.example/", "https://game.example/api/auth/login"]) assert.equal(navigationPolicy(value, base), "game");
  for (const value of ["https://other.example/", "https://game.example.evil.test/"]) assert.equal(navigationPolicy(value, base), "external");
  for (const value of ["file:///etc/passwd", "javascript:alert(1)", "intent://launch", "data:text/html,test", "http://game.example", "https://user:pass@game.example", "about:blank"]) {
    assert.equal(navigationPolicy(value, base), "block");
  }
});

test("external navigation explains its destination without exposing URL parameters", () => {
  const message = blockedExternalMessage("https://news.example/story?token=private#section");
  assert.match(message, /news\.example/);
  assert.match(message, /stopped so Curb Alert stays in Expo Go/);
  assert.doesNotMatch(message, /private|section|\?/);
  assert.doesNotMatch(blockedExternalMessage("javascript:alert(1)"), /alert|javascript/);
});

test("lifecycle commands carry only active/inactive, never auth or save state", () => {
  const { runInNewContext } = require("node:vm");
  for (const active of [false, true]) {
    let actual;
    runInNewContext(lifecycleScript(active), {
      window: { dispatchEvent: event => { actual = event; } },
      CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options.detail; } },
    });
    assert.equal(actual.type, "curb-alert-host-state");
    assert.deepEqual(Object.keys(actual.detail), ["active"]);
    assert.equal(actual.detail.active, active);
  }
});
