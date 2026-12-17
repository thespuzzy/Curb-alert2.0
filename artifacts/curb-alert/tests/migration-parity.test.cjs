const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const client = path.resolve(__dirname, "../src");
const server = path.resolve(__dirname, "../../api-server/src/legacy");

function compareTree(relative) {
  const left = path.join(client, relative);
  const right = path.join(server, relative);
  for (const entry of fs.readdirSync(left, { withFileTypes: true })) {
    const next = path.join(relative, entry.name);
    if (entry.isDirectory()) compareTree(next);
    else assert.deepEqual(fs.readFileSync(path.join(client, next)),
      fs.readFileSync(path.join(server, next)), `client/server parity: ${next}`);
  }
}

test("ported client and authoritative server retain identical gameplay rules and API handlers", () => {
  compareTree("lib/game");
  compareTree("lib/server");
  compareTree("db");
  assert.deepEqual(fs.readFileSync(path.join(client, "lib/season.ts")),
    fs.readFileSync(path.join(server, "lib/season.ts")));
  // Legacy Next source remains as a reference; runtime endpoints live on the API artifact.
  function compareRoutes(directory = "") {
    for (const entry of fs.readdirSync(path.join(client, "app/api", directory), { withFileTypes: true })) {
      const relative = path.join(directory, entry.name);
      if (entry.isDirectory()) compareRoutes(relative);
      else assert.deepEqual(fs.readFileSync(path.join(client, "app/api", relative)),
        fs.readFileSync(path.join(server, "api", relative)), `route parity: ${relative}`);
    }
  }
  compareRoutes();
});
