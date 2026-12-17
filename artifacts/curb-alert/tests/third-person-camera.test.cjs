const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const THREE = require("three");
require("./game-fixtures.cjs");
const {cameraRelativeInput,keyboardMovement,ThirdPersonLook}=require("../src/lib/game/third-person-controls.ts");
const {Engine}=require("../src/lib/game/engine.ts");
const {defaultState}=require("../src/lib/game/types.ts");
const {hazeRange}=require("../src/lib/game/street-atmosphere.ts");

// Exercise the actual camera method without requiring a WebGL context.
const source = fs.readFileSync("src/lib/game/renderer3d.ts","utf8");
const gameSource = fs.readFileSync("src/components/Game.tsx","utf8");
assert(!source.includes('"overhead"'),"overhead gameplay must remain unavailable");
assert(!gameSource.includes("tweaker_cam"),"old stored preferences must not select a camera mode");
const method = source.slice(source.indexOf("  private updateCamera("),source.indexOf("  private label("));
assert(method.includes("private updateCamera"),"camera method must be found");
const compiled = ts.transpileModule(`class Harness { ${method} }; return Harness;`,{
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None},
}).outputText;
const {firstPersonEyeHeight,WORLD_EYE_HEIGHT}=require("../src/lib/game/avatar-scale.ts");
const Harness = new Function("WORLD_PX","collidesBuilding","firstPersonEyeHeight",compiled)(10000,(_world,x)=>x<40,firstPersonEyeHeight);

function scene(car=null) {
  const h = new Harness();
  Object.assign(h,{
    engine:{x:500,y:500,angle:0,car,world:{},high:false,hurt:0,paused:false,input:{x:0,y:0}},
    thirdPersonLook:new ThirdPersonLook(),
    lastCamMode:"",
    fpActionDip:0,camKick:0,
    camPos:new THREE.Vector3(500,320,750),
    camLook:new THREE.Vector3(),
    tmpV:new THREE.Vector3(),
    scene:{fog:new THREE.Fog()},
    camera:new THREE.PerspectiveCamera(54),
    w:390,h:844,
    groundAt:()=>0,
    applyHaze(firstPerson){
      const range=hazeRange("medium",1,firstPerson);
      this.scene.fog.near=range.near;this.scene.fog.far=range.far;
    },
    recenterCamera(){this.thirdPersonLook.recenter(this.engine.car?.angle ?? this.engine.angle);},
  });
  return h;
}
const run=(h,seconds)=>{for(let t=0;t<seconds-1e-9;t+=1/60) h.updateCamera(1/60);};

test("walking starts immediately behind the character, never in an overhead view",()=>{
  const h=scene();
  h.updateCamera(.016);
  assert(h.camPos.x<500);
  assert(h.camPos.y>26 && h.camPos.y<60);
  assert.equal(h.camPos.z,500);
  assert(h.camLook.x>500);
  assert.equal(h.scene.fog.near,hazeRange("medium",1,false).near);
});

test("first-person camera sits at eye level with clear near clipping and stable backward look",()=>{
  const h=scene();
  h.cameraView="first";
  h.thirdPersonLook.firstPerson=true;
  h.updateCamera(.016);
  assert.equal(h.camPos.x,500);
  assert.equal(h.camPos.z,500);
  assert.equal(h.camPos.y,WORLD_EYE_HEIGHT);
  assert.equal(h.camera.near,.6);
  assert.equal(h.camLook.y,WORLD_EYE_HEIGHT,"starts with a level horizon");
  assert.equal(h.thirdPersonLook.freeLook,true);
  h.engine.angle=Math.PI;
  h.updateCamera(.016);
  assert(h.camLook.x>500,"backing up must not turn the camera around");
  h.thirdPersonLook.drag(0,-100);
  h.updateCamera(.016);
  assert(h.camLook.y>h.camPos.y,"right stick can look upward");
  assert.deepEqual(h.playerHealthAnchor(),[195,844*.62],"health stays visible without an avatar");
});

test("first-person vehicle/bicycle view and return to third person",()=>{
  for(const model of ["beater","bicycle"]){
    const h=scene({angle:Math.PI/2,speed:0,model});
    h.cameraView="first";h.thirdPersonLook.firstPerson=true;
    h.updateCamera(.016);
    assert.equal(h.camPos.y,firstPersonEyeHeight(model));
    assert(h.camLook.z>500);
    h.engine.car.angle=0;h.engine.car.speed=100;run(h,1);
    assert(h.camLook.x>500,"driver view follows vehicle turns by default");
    h.thirdPersonLook.drag(50,0);
    const lookedHeading=h.thirdPersonLook.heading;
    h.engine.car.angle=2;h.updateCamera(.016);
    assert.equal(h.thirdPersonLook.heading,lookedHeading,"deliberate driver free look remains available");
    h.cameraView="third";h.thirdPersonLook.firstPerson=false;
    h.updateCamera(.016);
    assert.equal(h.camera.near,5);
    assert((h.camPos.x-500)*Math.cos(h.engine.car.angle)
      +(h.camPos.z-500)*Math.sin(h.engine.car.angle)<0,"third-person camera is behind vehicle again");
  }
});

test("walking camera follows real travel gradually and respects a deliberate swipe",()=>{
  const h=scene();
  h.updateCamera(.016);
  h.engine.angle=Math.PI/2;
  h.engine.input={x:0,y:1};
  run(h,6);
  assert(Math.abs(h.thirdPersonLook.heading-Math.PI/2)<.01);
  assert(h.camPos.z<500);
  h.thirdPersonLook.drag(60,-10);
  const freeHeading=h.thirdPersonLook.heading;
  h.engine.angle=-Math.PI/2;
  run(h,1);
  assert.equal(h.thirdPersonLook.heading,freeHeading);
  h.recenterCamera();
  h.engine.angle=-Math.PI/2;
  h.updateCamera(.016);
  assert.equal(h.thirdPersonLook.freeLook,false);
  assert.equal(h.thirdPersonLook.heading,-Math.PI/2);
  assert(h.camPos.z>500);
});

test("vehicle camera also permits deliberate free look without changing steering",()=>{
  const h=scene({angle:0,speed:0});
  h.updateCamera(.016);
  h.thirdPersonLook.drag(80,20);
  const heading=h.thirdPersonLook.heading;
  h.engine.car.angle=1.7;
  h.updateCamera(1);
  assert.equal(h.thirdPersonLook.heading,heading);
  assert.equal(h.engine.car.angle,1.7);
  h.recenterCamera();
  h.updateCamera(1);
  assert.equal(h.thirdPersonLook.heading,1.7);
});

test("health anchor tracks the projected feet in portrait/landscape and hides offscreen",()=>{
  for(const [w,height] of [[390,844],[844,390]]) {
    const h=scene();
    h.w=w;h.h=height;
    h.camera.aspect=w/height;h.camera.updateProjectionMatrix();
    h.updateCamera(.016);h.camera.updateMatrixWorld();
    const feet=new THREE.Vector3(500,1,500).project(h.camera);
    const anchor=h.playerHealthAnchor();
    assert(anchor,"feet should be visible");
    assert(Math.abs(anchor[0]-w/2)<1);
    assert(Math.abs(anchor[1]-(((1-feet.y)/2)*height+10))<.001,"bar sits below the feet");
    h.engine.x=-10000;
    assert.equal(h.playerHealthAnchor(),null);
  }
});

test("car and bicycle cameras ease behind moving vehicles and ease boom length on exit",()=>{
  for(const kind of ["sedan","bicycle"]) {
    for(const angle of [0,Math.PI/2,Math.PI,-Math.PI/2]) {
      const h=scene({kind,angle,speed:100});
      h.updateCamera(.016);
      const dx=h.camPos.x-500,dz=h.camPos.z-500;
      assert(dx*Math.cos(angle)+dz*Math.sin(angle)<-140);
      assert(h.camPos.y<80,"vehicle camera is not overhead");
      h.engine.car.angle+=Math.PI/2;
      run(h,3);
      assert((h.camPos.x-500)*Math.cos(h.engine.car.angle)+(h.camPos.z-500)*Math.sin(h.engine.car.angle)<-140);
      h.engine.car=null;
      run(h,3);
      assert(h.camPos.y<60,"exit eases back to walking third-person");
    }
  }
});

test("third-person camera pulls forward before buildings instead of looking through walls",()=>{
  for(const car of [null,{angle:0,speed:0}]) {
    const h=scene(car);
    h.engine.x=60;
    h.updateCamera(.016);
    assert(h.camPos.x>=40);
    assert(h.camPos.x<60);
  }
});

test("walking directions project onto the correct screen axes at every camera heading",()=>{
  for(const heading of [0,Math.PI/2,Math.PI,-Math.PI/2,.73]) {
    const h=scene();
    h.engine.angle=heading;
    h.updateCamera(.016);
    h.camera.updateMatrixWorld();
    const origin=new THREE.Vector3(500,0,500).project(h.camera);
    for(const [key,axis,sign] of [["w","y",1],["s","y",-1],["d","x",1],["a","x",-1]]) {
      const input=cameraRelativeInput(keyboardMovement(new Set([key])),h.engine.angle);
      const projected=new THREE.Vector3(500+input.x*5,0,500+input.y*5).project(h.camera);
      assert((projected[axis]-origin[axis])*sign>0,`${key} must move in its displayed direction at ${heading}`);
    }
  }
});

test("vehicle forward, reverse and left/right steering agree with the trailing view",()=>{
  const cb={toast(){},modal(){},died(){},busted(){},heist(){}};
  for(const model of ["beater","bicycle"]) {
    for(const heading of [0,Math.PI/2,Math.PI,-Math.PI/2,.73]) {
      for(const [key,turnSign,speedSign] of [["w",0,1],["s",0,-1],["a",-1,1],["d",1,1]]) {
        const e=new Engine(123,defaultState(),100,100,cb);
        const car=e.newCar(model,100,100,heading,"parked");
        e.car=car;e.cars=[car];e.npcs=[];
        const input=cameraRelativeInput(keyboardMovement(new Set([key])),car.angle);
        e.drivePlayer(.01,input.x,input.y,Math.hypot(input.x,input.y));
        assert(car.speed*speedSign>0,`${model} ${key} must have correct throttle`);
        const turn=Math.atan2(Math.sin(car.angle-heading),Math.cos(car.angle-heading));
        if(turnSign) assert(turn*turnSign>0,`${model} ${key} steering must not reverse with heading`);
        else assert(Math.abs(turn)<1e-8,`${key} must not turn the vehicle`);
      }
    }
  }
});
