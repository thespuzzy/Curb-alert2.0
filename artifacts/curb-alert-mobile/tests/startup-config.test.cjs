const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");

const packageJson = JSON.parse(readFileSync(path.join(__dirname, "../package.json"), "utf8"));

test("Expo dev uses Replit's hosted HTTPS domain, not a broken ngrok hostname", () => {
  const dev = packageJson.scripts.dev;

  assert.match(dev, /create-launch login --session/);
  assert.match(dev, /EXPO_PACKAGER_PROXY_URL=https:\/\/\$REPLIT_EXPO_DEV_DOMAIN/);
  assert.match(dev, /REACT_NATIVE_PACKAGER_HOSTNAME=\$REPLIT_DEV_DOMAIN/);
  assert.match(dev, /expo start --port \$PORT/);
  assert.doesNotMatch(dev, /--tunnel/);
});
