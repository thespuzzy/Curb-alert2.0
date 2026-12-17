const { test } = require("node:test");
const assert = require("node:assert/strict");
require("./game-fixtures.cjs");
const { tutorialStep, tutorialRequired, tutorialMetadata, TUTORIAL_LENGTH } = require("../src/lib/game/tutorial.ts");

test("only enrolled new characters require onboarding; malformed enrolment fails closed", () => {
  assert.equal(tutorialStep({}), null);
  assert.equal(tutorialRequired(tutorialStep({})), false);
  for (const value of [-1, 1.5, 99, "6", null]) assert.equal(tutorialStep({ _tutorialStep: value }), 0);
  for (let i = 0; i <= TUTORIAL_LENGTH; i++) {
    assert.equal(tutorialRequired(tutorialStep({ _tutorialStep: i })), i < TUTORIAL_LENGTH);
    assert.deepEqual(tutorialMetadata({ _tutorialStep: i, cash: 999 }), { _tutorialStep: i });
  }
  assert.deepEqual(tutorialMetadata({ cash: 999 }), {});
});
