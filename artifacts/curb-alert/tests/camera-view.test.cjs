const {test}=require("node:test");
const assert=require("node:assert/strict");
require("./game-fixtures.cjs");
const {sanitizeCameraView,CAMERA_VIEW_STORAGE_KEY}=require("../src/lib/game/camera-view.ts");
test("new perspective preference supports first/third person, not old overhead values",()=>{
  assert.equal(sanitizeCameraView("first"),"first");
  for(const value of ["third","far","close","overhead","bad",null,{}])
    assert.equal(sanitizeCameraView(value),"third");
  assert.notEqual(CAMERA_VIEW_STORAGE_KEY,"tweaker_cam");
});
