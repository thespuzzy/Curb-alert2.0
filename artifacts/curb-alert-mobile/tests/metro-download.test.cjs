const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { readFileSync } = require("node:fs");
const { runInNewContext } = require("node:vm");
const path = require("node:path");

test("download diagnostics preserve middleware and never log request secrets", () => {
  const logs = [], module = { exports: {} };
  runInNewContext(readFileSync(path.join(__dirname, "../metro.config.js"), "utf8"), {
    module, __dirname,
    require: () => ({ getDefaultConfig: () => ({ resolver: {}, server: {} }) }),
    Date, console: { info: value => logs.push(value), warn: value => logs.push(value) },
  });
  let calls = 0;
  const handle = module.exports.server.enhanceMiddleware(() => { calls++; });
  const req = { url: "/?secret=never-log", headers: { "expo-platform": "android", cookie: "never-log" } };
  const res = new EventEmitter();
  res.statusCode = 200;
  handle(req, res);
  res.emit("finish"); res.emit("close");
  assert.equal(calls, 1);
  assert.equal(logs.length, 2);
  assert.match(logs[0], /start manifest platform=android/);
  assert.match(logs[1], /finish manifest status=200/);
  assert(!logs.join("").includes("never-log"));
  const aborted = new EventEmitter();
  handle({ url: "/artifacts/mobile/node_modules/expo-router/entry.bundle?token=never-log", headers: {} }, aborted);
  aborted.emit("close");
  assert.match(logs.at(-1), /interrupted bundle/);
  handle({ url: "/private-user-path", headers: {} }, new EventEmitter());
  assert(!logs.join("").includes("private-user-path"));
});
