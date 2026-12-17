const {test}=require("node:test"),assert=require("node:assert/strict");
require("./game-fixtures.cjs");
const {WORLD_AVATAR_SCALE,WORLD_EYE_HEIGHT,BICYCLE_RIDER_LIFT,firstPersonEyeHeight}=require("../src/lib/game/avatar-scale.ts");
test("first-person eye is at the scaled avatar's eyes, below a standard doorway",()=>{
  assert.equal(WORLD_EYE_HEIGHT,(36+.55*1.07)*WORLD_AVATAR_SCALE);
  assert(WORLD_EYE_HEIGHT>16&&WORLD_EYE_HEIGHT<20);
  assert(WORLD_EYE_HEIGHT<32*.65,"camera should not tower above the door handle or doorway");
  assert.equal(firstPersonEyeHeight(),WORLD_EYE_HEIGHT);
  assert.equal(firstPersonEyeHeight("bicycle"),WORLD_EYE_HEIGHT+BICYCLE_RIDER_LIFT);
  assert.equal(firstPersonEyeHeight("beater"),23,"driver seat height remains unchanged");
});
