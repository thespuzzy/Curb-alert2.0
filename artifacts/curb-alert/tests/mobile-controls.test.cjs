const {test}=require("node:test");
const assert=require("node:assert/strict");
require("./game-fixtures.cjs");
const {DriveAssist,steeringLock,steeringCurve,REVERSE_DELAY}=require("../src/lib/game/drive-assist.ts");
const {WalkingInput}=require("../src/lib/game/third-person-controls.ts");
const {cameraDragGain}=require("../src/lib/game/controls.ts");
const {Engine}=require("../src/lib/game/engine.ts");
const {CAR_MODELS}=require("../src/lib/game/vehicles.ts");
const {defaultState}=require("../src/lib/game/types.ts");
const {simulationOf,pendingInputs,replayInputs}=require("../src/lib/game/simulation.ts");
const cb={toast(){},modal(){},died(){},busted(){},heist(){}};
const HOLD={steer:0,gas:false,brake:false};

function driver(model="sedan",speed=0) {
  const p={id:123,state:{...defaultState(),tweak:100},lastSeen:new Date()};
  const e=new Engine(123,p.state,400,48,cb,simulationOf(p));
  e.car=e.newCar(model,400,48,0,"player");e.car.speed=speed;
  e.cars=[e.car];e.npcs=[];
  return e;
}
function assertValid(v) {
  assert(Number.isFinite(v.steer) && Math.abs(v.steer)<=1);
  assert(Number.isFinite(v.gas) && v.gas>=0 && v.gas<=1);
  assert(Number.isFinite(v.brake) && v.brake>=0 && v.brake<=1);
  assert.equal(typeof v.reverse,"boolean");
  for(const n of [v.steer,v.gas,v.brake]) {
    assert(!Object.is(n,-0));
    assert.equal(n,Math.round(n*1000)/1000);
  }
}
function drive(e,assist,input,seconds,each=()=>{}) {
  const max=CAR_MODELS[e.car.model].maxSpeed,dt=1/60;
  for(let t=0;t<seconds-1e-9;t+=dt) {
    const controls=assist.update({...HOLD,...input},e.car.speed,max,dt);
    assertValid(controls);e.vehicleControls=controls;
    e.drivePlayer(dt,0,0,1);each(controls,t+dt);
  }
}
test("steering has a dead zone, curved centre, and speed-aware lock",()=>{
  assert.equal(steeringCurve(.05),0);assert.equal(steeringCurve(-.05),0);
  assert.equal(steeringCurve(1),1);assert.equal(steeringCurve(-1),-1);
  assert.equal(steeringCurve(NaN),0);
  assert(steeringCurve(.5)>0 && steeringCurve(.5)<.5);
  assert.equal(steeringCurve(-.5),-steeringCurve(.5));
  let last=Infinity;
  for(let speed=0;speed<=350;speed+=10){
    const lock=steeringLock(speed,350);assert(lock<=last && lock>0);last=lock;
  }
  assert.equal(steeringLock(-200,350),steeringLock(200,350));
  assert(steeringLock(350,350)<steeringLock(0,350)*.5);
});
test("fast steering is gentler while slow vehicles still turn tightly",()=>{
  for(const model of ["sedan","sports","beater","bicycle"]) {
    const max=CAR_MODELS[model].maxSpeed;
    const assisted=driver(model,max),raw=driver(model,max);
    drive(assisted,new DriveAssist(),{steer:1,gas:true},.25);
    for(let i=0;i<15;i++){
      raw.vehicleControls={steer:1,gas:1,brake:0,reverse:false};raw.drivePlayer(1/60,0,0,1);
    }
    assert(assisted.car.angle>.05,model);
    assert(assisted.car.angle<raw.car.angle*.45,model);
    const slow=driver(model,80);
    drive(slow,new DriveAssist(),{steer:-1,gas:true},.3);
    assert(slow.car.angle<-.4,model);
  }
});
test("steering eases in and centres more quickly than it winds",()=>{
  const assist=new DriveAssist();
  let v=assist.update({...HOLD,steer:1},0,350,1/60);
  assert(v.steer>0 && v.steer<.15);
  let winding=0,unwinding=0;
  while(v.steer<.81 && winding<200){v=assist.update({...HOLD,steer:1},0,350,1/60);winding++;}
  while(v.steer>0 && unwinding<200){v=assist.update(HOLD,0,350,1/60);unwinding++;}
  assert.equal(v.steer,0);assert(unwinding<winding);assert(winding<15);
});
test("progressive Brake stops, reverses after a hold, and Gas restores Drive",()=>{
  const e=driver("sedan",300),assist=new DriveAssist();
  drive(e,assist,{brake:true},.1);
  assert(e.car.speed>230 && e.car.speed<290);
  assert.equal(e.car.braking,true);
  let stoppedAt=null;
  drive(e,assist,{brake:true},3,(_c,t)=>{if(stoppedAt===null && e.car.speed<=0) stoppedAt=t+.1;});
  assert(stoppedAt>.45 && stoppedAt<1.2);
  assert.equal(assist.reverse,true);assert(e.car.speed<-60);
  let braked=false;
  drive(e,assist,{gas:true},.1,c=>{if(c.brake>0 && c.gas===0) braked=true;});
  assert(braked);
  drive(e,assist,{gas:true},1.5);
  assert.equal(assist.reverse,false);assert(e.car.speed>150);
});
test("separate Brake taps do not accumulate reverse and resting restores Drive",()=>{
  const e=driver(),assist=new DriveAssist();
  drive(e,assist,{brake:true},REVERSE_DELAY-.05);
  assert.equal(assist.reverse,false);assert.equal(e.car.speed,0);
  drive(e,assist,{},.5);
  drive(e,assist,{brake:true},REVERSE_DELAY-.05);
  assert.equal(assist.reverse,false);
  drive(e,assist,{brake:true},1);
  assert.equal(assist.reverse,true);assert(e.car.speed<0);
  drive(e,assist,{},4);
  assert.equal(assist.reverse,false);
});
test("both pedals favour Brake without selecting reverse",()=>{
  const e=driver("muscle",200),assist=new DriveAssist();
  drive(e,assist,{gas:true,brake:true},3);
  assert.equal(e.car.speed,0);assert.equal(assist.reverse,false);
});
test("manual reverse still works and reset clears vehicle input",()=>{
  const e=driver("pickup"),assist=new DriveAssist();
  assert.equal(assist.toggleGear(),true);
  drive(e,assist,{gas:true},1);
  assert(e.car.speed<-40);
  drive(e,assist,{brake:true},1.5);assert.equal(Math.abs(e.car.speed),0);
  assert.equal(assist.toggleGear(),false);
  drive(e,assist,{gas:true},1);assert(e.car.speed>100);
  assist.toggleGear();assist.reset();assert.equal(assist.reverse,false);
  assert.deepEqual(assist.update(HOLD,0,350,1/60),{steer:0,gas:0,brake:0,reverse:false});
});
test("assisted driving and eased walking replay identically on the server",()=>{
  for(const vehicle of [false,true]){
    const state={...defaultState(),tweak:100};
    const initial=simulationOf({id:123,state,lastSeen:new Date()});
    const make=()=>{
      const e=new Engine(123,structuredClone(state),400,48,cb,structuredClone(initial));
      e.npcs=[];e.cars=[];
      if(vehicle){e.car=e.newCar("sedan",400,48,0,"player");e.cars=[e.car];}
      return e;
    };
    const client=make(),server=make(),assist=new DriveAssist(),walk=new WalkingInput();
    for(let frame=0;frame<32;frame++){
      if(vehicle){
        client.vehicleControls=assist.update({
          steer:frame<8?0:frame<16?.8:-.3,gas:frame<16,brake:frame>=16
        },client.car.speed,CAR_MODELS.sedan.maxSpeed,.05);
        assertValid(client.vehicleControls);
      }else{
        client.input=walk.update(frame<24?{x:.4,y:-.8}:{x:0,y:0},frame*.03,.05);
      }
      client.update(.05);
    }
    const inputs=pendingInputs(client);assert.equal(inputs.length,32);
    replayInputs(server,inputs,Date.now()+100,Date.now()-1000);
    assert.deepEqual(server.state,client.state);
    assert.equal(server.x,client.x);assert.equal(server.y,client.y);assert.equal(server.angle,client.angle);
    if(vehicle) for(const key of ["x","y","angle","speed"]) assert.equal(server.car[key],client.car[key],key);
  }
});
test("camera sensitivity scales swipe distance at the lowest setting",()=>{
  assert.equal(cameraDragGain(10),.25);
  assert.equal(cameraDragGain(50),1.25);
  assert.equal(cameraDragGain(200),5);
});
