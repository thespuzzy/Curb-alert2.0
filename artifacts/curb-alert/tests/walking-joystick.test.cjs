const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),ts=require("typescript");
require.extensions[".ts"]=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,"utf8"),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
}).outputText,f);
const {joystickInput,joystickKnob,movementStickAxis}=require("../src/lib/game/controls.ts");

test("walking joystick only moves forward and backward",()=>{
  assert.deepEqual(joystickInput(80,0,100,"vertical"),{x:0,y:0});
  assert.deepEqual(joystickInput(-80,0,100,"vertical"),{x:0,y:0});
  assert.deepEqual(joystickInput(0,-25,100,"vertical"),{x:0,y:-.5});
  assert.deepEqual(joystickInput(0,25,100,"vertical"),{x:0,y:.5});
  assert.deepEqual(joystickInput(100,-25,100,"vertical"),{x:0,y:-.5});
  assert.deepEqual(joystickInput(-100,25,100,"vertical"),{x:0,y:.5});
});

test("vertical movement keeps sensitivity and maximum speed",()=>{
  assert.equal(joystickInput(80,-25,50,"vertical").y,-.25);
  assert.equal(joystickInput(80,-25,200,"vertical").y,-1);
  assert.equal(joystickInput(80,500,200,"vertical").y,1);
});

test("default joystick still allows left/right vehicle steering",()=>{
  assert.deepEqual(joystickInput(25,0,100),{x:.5,y:0});
  assert.deepEqual(joystickInput(-25,0,100),{x:-.5,y:0});
});

test("free walking and horizontal steering keep the thumb inside the rim",()=>{
  assert.equal(movementStickAxis(false),"free");
  assert.equal(movementStickAxis(true),"horizontal");
  assert.deepEqual(joystickInput(25,120,100,"horizontal"),{x:.5,y:0});
  assert.deepEqual(joystickKnob(25,120,"horizontal"),{dx:25,dy:0});
  const thumb=joystickKnob(100,100);
  assert(Math.abs(Math.hypot(thumb.dx,thumb.dy)-50)<1e-9);
  assert.deepEqual(joystickKnob(NaN,0),{dx:0,dy:0});
});
