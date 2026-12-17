const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const ts = require("typescript");
const path = require("node:path");

test("a missed ready message is recoverable only by the actual trusted parent", () => {
  const listeners = new Map();
  const messages = [];
  const parent = { postMessage: (data, origin) => messages.push({ data, origin }) };
  const window = {
    addEventListener: (name, callback) => listeners.set(name, callback),
    removeEventListener: name => listeners.delete(name),
    dispatchEvent() {},
  };
  const exports = {};
  const source = fs.readFileSync(path.join(__dirname, "../src/lib/mobile-host.ts"), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  vm.runInNewContext(compiled, {
    exports, window, parent, URL, URLSearchParams,
    location: { search: "?mobileHost=1" },
    document: { referrer: "https://mobile.example/" },
  });
  const cleanup = exports.installMobileHost();
  assert.equal(messages.length, 1);
  const message = listeners.get("message");
  message({ source: parent, origin: "https://evil.example", data: { type: "curb-alert-host-hello" } });
  message({ source: {}, origin: "https://mobile.example", data: { type: "curb-alert-host-hello" } });
  assert.equal(messages.length, 1);
  message({ source: parent, origin: "https://mobile.example", data: { type: "curb-alert-host-hello" } });
  assert.equal(messages.length, 2);
  assert.equal(messages[1].data.type, "curb-alert-ready");
  assert.equal(messages[1].origin, "https://mobile.example");
  cleanup();
  assert.equal(listeners.size, 0);
});
