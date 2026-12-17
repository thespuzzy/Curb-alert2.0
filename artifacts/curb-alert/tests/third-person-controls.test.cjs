const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), ts = require("typescript");
require.extensions[".ts"] = (m,f) => m._compile(ts.transpileModule(fs.readFileSync(f,"utf8"),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
}).outputText,f);
const {cameraRelativeInput,keyboardMovement,ThirdPersonLook,WalkingInput,LOOK_HOLD,WALK_FOLLOW_RATE} = require("../src/lib/game/third-person-controls.ts");
const close = (actual,expected) => assert(Math.abs(actual-expected)<1e-9,`${actual} != ${expected}`);
test("forward/back/strafe follow each camera heading rather than map north",()=>{
  for(const angle of [0,Math.PI/2,Math.PI,-Math.PI/2,.73]) {
    const forward=cameraRelativeInput({x:0,y:-1},angle);
    close(forward.x,Math.cos(angle));close(forward.y,Math.sin(angle));
    const back=cameraRelativeInput({x:0,y:1},angle);
    close(back.x,-forward.x);close(back.y,-forward.y);
    const right=cameraRelativeInput({x:1,y:0},angle);
    close(right.x,-Math.sin(angle));close(right.y,Math.cos(angle));
  }
});
test("sensitivity strength is retained and combined input never increases top speed",()=>{
  close(Math.hypot(...Object.values(cameraRelativeInput({x:.2,y:-.3},.8))),Math.hypot(.2,.3));
  for(let i=0;i<32;i++) {
    const input=cameraRelativeInput({x:2,y:-2},i*.2);
    close(Math.hypot(input.x,input.y),1);
    assert(Math.abs(input.x)<=1 && Math.abs(input.y)<=1);
  }
  assert.deepEqual(cameraRelativeInput({x:0,y:0},0),{x:0,y:0});
});
test("keyboard aliases do not double movement and opposing keys cancel",()=>{
  assert.deepEqual(keyboardMovement(new Set(["w","arrowup","d"])),{x:1,y:-1});
  assert.deepEqual(keyboardMovement(new Set(["w","s","a","d"])),{x:0,y:0});
});
test("look dragging rotates independently of character, clamps pitch, and recenters",()=>{
  const look=new ThirdPersonLook();
  look.recenter(.4);look.drag(100,50);
  close(look.heading,1);close(look.elevation,.52);
  look.drag(100000,100000);
  assert(look.heading>=-Math.PI && look.heading<=Math.PI);
  assert.equal(look.elevation,1.05);
  look.drag(0,-100000);assert.equal(look.elevation,.08);
  const before={...look};look.drag(NaN,1);assert.deepEqual({...look},before);
  look.recenter(-1.2);assert.equal(look.heading,-1.2);assert.equal(look.elevation,.32);
});

test("look input holds the camera before smoothly restoring follow",()=>{
  const look=new ThirdPersonLook();
  assert.equal(look.freeLook,false);
  look.drag(0,0);look.drag(NaN,1);assert.equal(look.freeLook,false);
  look.drag(20,0);assert.equal(look.freeLook,true);
  const heading=look.heading;
  for(let t=0;t<LOOK_HOLD-.05;t+=.01) look.followWalk(1,.01);
  close(look.heading,heading);
  for(let t=0;t<3;t+=.01) look.followWalk(1,.01);
  assert.equal(look.freeLook,false);
  assert(look.heading>heading && look.heading<1);
  look.recenter(-1);assert.equal(look.freeLook,false);
  close(look.heading,-1);
});

test("walking input eases toward the displayed view, preserves strength, and stops fully",()=>{
  for(const heading of [0,Math.PI/2,-2,.73]) {
    const control=new WalkingInput();
    const input={x:.3,y:-.4};
    const expected=cameraRelativeInput(input,heading);
    const first=control.update(input,heading,1/60);
    assert(Math.hypot(first.x,first.y)>0 && Math.hypot(first.x,first.y)<.5);
    let next;
    for(let frame=0;frame<120;frame++) next=control.update(input,heading,1/60);
    assert(Math.abs(next.x-expected.x)<.001 && Math.abs(next.y-expected.y)<.001);
    for(let frame=0;frame<120;frame++) next=control.update({x:0,y:0},heading,1/60);
    assert.deepEqual(next,{x:0,y:0});
    control.reset();
    assert.deepEqual(control.update({x:0,y:0},heading,.1),{x:0,y:0});
  }
});

test("walking camera does not spin when reversing and follows sideways travel at a capped rate",()=>{
  const look=new ThirdPersonLook();
  look.recenter(0);
  for(let i=0;i<300;i++) look.followWalk(Math.PI,1/60);
  assert(Math.abs(look.heading)<1e-8);
  for(let i=0;i<120;i++){
    const before=look.heading;
    look.followWalk(Math.PI/2,1/60);
    assert(look.heading>=before && look.heading-before<=WALK_FOLLOW_RATE/60+1e-9);
  }
  const heading=look.heading;
  for(let i=0;i<120;i++) look.followWalk(null,1/60);
  close(look.heading,heading);
});

test("held look prevents camera assist and first person walking turns only by hand",()=>{
  for(const firstPerson of [false,true]){
    const look=new ThirdPersonLook();
    look.firstPerson=firstPerson;
    look.recenter(0);
    look.drag(40,0);
    const heading=look.heading;
    for(let frame=0;frame<300;frame++){
      look.hold();
      look.followWalk(2,1/60);
      close(look.heading,heading);
    }
    if(firstPerson){
      for(let frame=0;frame<300;frame++) look.followWalk(2,1/60);
      close(look.heading,heading);
    }
  }
});

test("right camera stick turns continuously and consistently at different frame rates",()=>{
  for(const rate of [30,60,120]) {
    const look=new ThirdPersonLook();
    for(let i=0;i<rate;i++) look.stick({x:.5,y:0},1/rate);
    assert.equal(look.freeLook,true);
    close(look.heading,1.08);
    const heading=look.heading;
    for(let i=0;i<rate;i++) look.stick({x:0,y:0},1/rate);
    close(look.heading,heading);
    look.recenter(0);look.stick({x:0,y:0},1/rate);
    assert.equal(look.freeLook,false);
  }
});

test("settling preserves the shot and smoothly follows a vehicle",()=>{
  for (const firstPerson of [false, true]) {
    const look = new ThirdPersonLook();
    look.firstPerson = firstPerson;
    look.drag(100,100);
    assert.equal(look.freeLook,true);
    const before=look.heading;
    look.settle();
    assert.equal(look.freeLook,false);
    close(look.heading,before);
    look.followVehicle(.7,100,1/60);
    assert(look.heading>before && look.heading<.7);
    for(let i=0;i<300;i++) look.followVehicle(.7,100,1/60);
    assert(Math.abs(look.heading-.7)<.001);
  }
});

test("camera sensitivity slows both axes without changing direction",()=>{
  const slow = new ThirdPersonLook(), normal = new ThirdPersonLook();
  slow.stick({x:1,y:1},.1,10);
  normal.stick({x:1,y:1},.1,100);
  close(slow.heading,normal.heading*.1);
  close(slow.elevation-.32,(normal.elevation-.32)*.1);
});

test("camera stick clamps elevation, bad input and background frame spikes",()=>{
  const look=new ThirdPersonLook();
  look.stick({x:NaN,y:0},1);look.stick({x:1,y:1},NaN);
  look.stick({x:1,y:0},-1);
  assert.equal(look.freeLook,false);
  look.stick({x:1,y:0},30);close(look.heading,.216);
  for(let i=0;i<100;i++) look.stick({x:0,y:1},.1);
  close(look.elevation,1.05);
  for(let i=0;i<100;i++) look.stick({x:0,y:-1},.1);
  close(look.elevation,.08);
});
