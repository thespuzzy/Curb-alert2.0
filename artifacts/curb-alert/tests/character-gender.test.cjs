const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
require.extensions[".ts"] = (module, filename) => {
  module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, filename);
};
const { defaultLook, sanitizeLook, randomLook, lookKey } = require("../src/lib/game/look.ts");

test("female appearance survives sanitization and JSON persistence", () => {
  const female = { ...defaultLook(), gender: "female", facial: "none", hair: "long" };
  assert.deepEqual(sanitizeLook(JSON.parse(JSON.stringify(female))), female);
  assert.notEqual(lookKey(female), lookKey(defaultLook()));
});

test("legacy and invalid appearances retain the original male model", () => {
  const legacy = defaultLook();
  delete legacy.gender;
  assert.deepEqual(sanitizeLook(legacy), defaultLook());
  for (const gender of [null, {}, "invalid", 1]) {
    assert.equal(sanitizeLook({ ...legacy, gender }).gender, "male");
  }
});

test("randomizing preserves the selected gender and valid customizations", () => {
  for (const gender of ["female", "male"]) for (let i = 0; i < 40; i++) {
    const look = randomLook(gender);
    assert.equal(look.gender, gender);
    if (gender === "female") assert.equal(look.facial, "none");
    assert.deepEqual(sanitizeLook(look), look);
  }
});
