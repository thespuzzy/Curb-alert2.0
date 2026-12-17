const {test}=require("node:test");
const assert=require("node:assert/strict");
require("./game-fixtures.cjs");
const {drivingInput,drivingAcceleration,joystickInput}=require("../src/lib/game/controls.ts");
const {cameraRelativeInput}=require("../src/lib/game/third-person-controls.ts");
const {Engine}=require("../src/lib/game/engine.ts");
const {defaultState}=require("../src/lib/game/types.ts");
const {exportSimulation,simulationOf,pendingInputs,replayInputs}=require("../src/lib/game/simulation.ts");
const {REPLAY_VERSION}=require("../src/lib/game/replay-version.ts");
const cb={toast(){},modal(){},died(){},busted(){},heist(){}};
const close=(a,b)=>assert(Math.abs(a-b)<1e-9,`${a} != ${b}`);
function driver(energy=100,speed=0) {
  const p={id:123,state:{...defaultState(),tweak:energy},lastSeen:new Date()};
  const e=new Engine(123,p.state,100,100,cb,simulationOf(p));
  e.car=e.newCar("beater",100,100,0,"player");e.car.speed=speed;
  e.cars=[e.car];e.npcs=[];
  return e;
}

test("driving sensitivity changes full-stick steering, not straight throttle",()=>{
  for(const input of [{x:1,y:0},{x:.5,y:-1},{x:-.5,y:-1}]) {
    const angles=[50,100,200].map(s=>{
      const shaped=drivingInput(input,s);
      assert(shaped.y<0,"sideways steering must not accidentally engage reverse");
      return Math.abs(Math.atan2(shaped.x,-shaped.y));
    });
    assert(angles[0]<angles[1] && angles[1]<=angles[2]);
  }
  for(const sensitivity of [50,100,200]) {
    const forward=drivingInput({x:0,y:-1},sensitivity);
    close(forward.x,0);close(forward.y,-1);
    const reverse=drivingInput({x:0,y:1},sensitivity);
    close(reverse.x,0);close(reverse.y,1);
    assert.deepEqual(drivingInput({x:0,y:0},sensitivity),{x:0,y:0});
  }
  assert.deepEqual(joystickInput(25,0,50),{x:.25,y:0},"walking sensitivity remains unchanged");
});

test("gentler sensitivity produces smaller real turns at every vehicle heading",()=>{
  for(const heading of [0,Math.PI/2,Math.PI,-Math.PI/2]) {
    const angles=[];
    for(const sensitivity of [50,100,200]) {
      const e=driver();e.car.angle=heading;
      const input=cameraRelativeInput(drivingInput({x:.2,y:-1},sensitivity),heading);
      // Enough time for the engine to resolve each requested gentle turn.
      e.drivePlayer(1,input.x,input.y,Math.hypot(input.x,input.y));
      angles.push(Math.abs(Math.atan2(Math.sin(e.car.angle-heading),Math.cos(e.car.angle-heading))));
    }
    assert(angles[0]<angles[1] && angles[1]<angles[2]);
  }
});

test("acceleration is smoothly reduced below 75 and normal at 75 through 100 energy",()=>{
  const energies=[0,25,50,74,75,100];
  const speeds=energies.map(energy=>{
    const e=driver(energy);
    e.drivePlayer(.05,1,0,1);
    return e.car.speed;
  });
  for(let i=1;i<5;i++) assert(speeds[i]>speeds[i-1]);
  close(speeds[4],speeds[5]);
  close(drivingAcceleration(75),1);
  close(drivingAcceleration(100),1);
  assert(drivingAcceleration(74.999)<1);
  close(drivingAcceleration(0),.35);
  const reverse=energies.map(energy=>{
    const e=driver(energy);e.drivePlayer(.05,-1,0,1);return e.car.speed;
  });
  assert(reverse[0]<0 && reverse[0]>reverse[4]);
  close(reverse[4],reverse[5]);
});

test("low energy does not weaken braking or coasting and does not lower top speed",()=>{
  for(const [speed,ix,mag] of [[300,1,1],[20,-1,1],[-20,1,1],[100,0,0]]) {
    const low=driver(0,speed),full=driver(100,speed);
    low.drivePlayer(.02,ix,0,mag);full.drivePlayer(.02,ix,0,mag);
    close(low.car.speed,full.car.speed);
  }
  const low=driver(0),full=driver(100);
  for(let i=0;i<200;i++) {
    for(const e of [low,full]) {
      e.car.x=100;e.car.y=100;
      e.drivePlayer(.1,1,0,1);
    }
  }
  assert(Math.abs(low.car.speed-full.car.speed)<.05);
});

test("previous committed driving runtime upgrades without changing any runtime field",()=>{
  const e=driver(50,80),old=exportSimulation(e);
  old.replayVersion={protocol:3,rules:5};
  const p={id:123,state:{...e.state,_simulation:old},lastSeen:new Date()};
  const upgraded=simulationOf(p);
  assert.deepEqual(upgraded,{...old,replayVersion:REPLAY_VERSION});
  assert.deepEqual(p.state._simulation,old,"conversion must not mutate the saved snapshot");
});

test("energy-limited driving replays identically on the server",()=>{
  const client=driver(50),initial=exportSimulation(client),state=structuredClone(client.state);
  const server=new Engine(123,state,100,100,cb,initial);
  client.input={x:1,y:0};
  client.update(.05);client.update(.05);
  const inputs=pendingInputs(client);
  replayInputs(server,inputs,Date.now()+100,Date.now()-1000);
  assert.deepEqual(server.state,client.state);
  close(server.car.speed,client.car.speed);
});

test("pedal controls separate steering, throttle, braking and reverse",()=>{
  const e=driver(100);
  const set=(values)=>{e.vehicleControls={steer:0,gas:0,brake:0,reverse:false,...values};};
  set({steer:1});
  e.drivePlayer(.05,0,0,1);
  close(e.car.speed,0);close(e.car.angle,0);
  set({gas:1});e.drivePlayer(.05,0,0,1);
  assert(e.car.speed>0);
  const straight=e.car.angle;
  set({gas:1,steer:1});e.drivePlayer(.05,0,0,1);
  assert(e.car.angle>straight);
  const prior=e.car.speed;
  set({gas:1,brake:1});e.drivePlayer(.05,0,0,1);
  assert(e.car.speed<prior,"brake must override gas");
  for(let i=0;i<20;i++) e.drivePlayer(.05,0,0,1);
  close(e.car.speed,0);
  set({gas:1,reverse:true});e.drivePlayer(.05,0,0,1);
  assert(e.car.speed<0,"reverse is explicitly selected, never caused by the brake");
  set({brake:1,reverse:true});e.drivePlayer(.05,0,0,1);
  close(e.car.speed,0);
});

test("pedals preserve energy thresholds and braking at all energy levels",()=>{
  const speeds=[0,74.99,75,100].map(energy=>{
    const e=driver(energy);
    e.vehicleControls={steer:0,gas:1,brake:0,reverse:false};
    e.drivePlayer(.05,0,0,1);
    return e.car.speed;
  });
  assert(speeds[0]<speeds[1] && speeds[1]<speeds[2]);close(speeds[2],speeds[3]);
  const braking=[0,100].map(energy=>{
    const e=driver(energy,100);
    e.vehicleControls={steer:0,gas:0,brake:1,reverse:false};
    e.drivePlayer(.05,0,0,1);
    return e.car.speed;
  });
  close(braking[0],braking[1]);
});

test("new pedal inputs replay exactly, reject invalid controls, and preserve prior committed runtime",()=>{
  const client=driver(50),initial=exportSimulation(client),state=structuredClone(client.state);
  const server=new Engine(123,state,100,100,cb,initial);
  client.vehicleControls={steer:.4,gas:1,brake:0,reverse:false};
  client.update(.05);client.update(.05);
  client.vehicleControls={steer:-.4,gas:0,brake:1,reverse:false};
  client.update(.05);
  const inputs=pendingInputs(client);
  replayInputs(server,inputs,Date.now()+100,Date.now()-1000);
  assert.deepEqual(server.state,client.state);
  close(server.car.speed,client.car.speed);close(server.car.angle,client.car.angle);
  for(const invalid of [null,[],{steer:2,gas:0,brake:0,reverse:false},
    {steer:0,gas:-1,brake:0,reverse:false},{steer:0,gas:0,brake:2,reverse:false},
    {steer:0,gas:0,brake:0,reverse:"yes"}]) {
    const forged=structuredClone(inputs);
    forged[0].controls.vehicle=invalid;
    const target=new Engine(123,structuredClone(state),100,100,cb,initial);
    assert.throws(()=>replayInputs(target,forged,Date.now()+100,Date.now()-1000),/Invalid gameplay/);
  }
  const old=structuredClone(initial);old.replayVersion={protocol:3,rules:6};
  assert.deepEqual(simulationOf({id:123,state:{...state,_simulation:old},lastSeen:new Date()}),
    {...old,replayVersion:REPLAY_VERSION});
});
