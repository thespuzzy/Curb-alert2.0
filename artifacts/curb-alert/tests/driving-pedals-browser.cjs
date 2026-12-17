const assert=require("node:assert/strict");
const {randomBytes}=require("node:crypto");
const {execFileSync}=require("node:child_process");
const {chromium}=require("playwright");
const {Pool}=require("pg");
const fs=require("node:fs");
require("./game-fixtures.cjs");
const {Engine}=require("../src/lib/game/engine.ts");
const {sanitizeState}=require("../src/lib/game/types.ts");
const {simulationOf,exportSimulation}=require("../src/lib/game/simulation.ts");
if(process.env.REPLIT_DEPLOYMENT==="1") throw new Error("Development fixtures only");
const base=`https://${process.env.REPLIT_DEV_DOMAIN}`;
const pool=new Pool({connectionString:process.env.DATABASE_URL});
let browser,id;
(async()=>{
  const name=`Ped${randomBytes(4).toString("hex")}`,password=randomBytes(16).toString("hex");
  const r=await fetch(`${base}/api/auth/register`,{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({name,password,look:{}})});
  assert.equal(r.status,200);
  const session=await r.json();id=session.id;
  await require("./complete-tutorial.cjs")(base,session);
  const row=(await pool.query("SELECT state,last_seen FROM players WHERE id=$1",[id])).rows[0];
  const p={id,state:row.state,lastSeen:row.last_seen};
  const cb={toast(){},modal(){},died(){},busted(){},heist(){}};
  const e=new Engine(id,sanitizeState(row.state),100,100,cb,simulationOf(p));
  // Trusted DB fixture only; no auth bypass or browser-side vehicle injection.
  const car=e.newCar("beater",100,100,0,"player");car.hasDriver=true;
  e.car=car;e.cars=[car];e.npcs=[];e.state.vehicleModel="beater";
  await pool.query("UPDATE players SET x=100,y=100,state=$1 WHERE id=$2",
    [{...row.state,...e.state,_simulation:exportSimulation(e)},id]);
  browser=await chromium.launch({executablePath:execFileSync("which",["chromium"],{encoding:"utf8"}).trim(),
    args:["--no-sandbox","--disable-dev-shm-usage","--use-angle=swiftshader","--enable-unsafe-swiftshader",
      "--disable-background-timer-throttling","--disable-renderer-backgrounding"]});
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
  await context.addInitScript(()=>{localStorage.setItem("tweaker_quality","low");localStorage.setItem("tweaker_tips_v2","1");});
  const page=await context.newPage(),errors=[],saveErrors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("response",r=>{if(r.url().endsWith("/api/sync") && r.status()!==200)saveErrors.push(r.status());});
  await page.goto(base);
  await page.getByPlaceholder("Your street name").fill(name);
  await page.locator("input[type=password]").fill(password);
  await page.locator("form").getByRole("button",{name:"LOG IN",exact:true}).click();
  const gas=page.getByRole("button",{name:"Gas",exact:true});
  const brake=page.getByRole("button",{name:"Brake",exact:true});
  await gas.waitFor({timeout:90000});
  await page.waitForFunction(()=>window.__game?.time>.15,null,{timeout:90000});
  const cdp=await context.newCDPSession(page);
  const touch=(type,points)=>cdp.send("Input.dispatchTouchEvent",{type,touchPoints:points.map(p=>({
    ...p,radiusX:4,radiusY:4,force:1,
  }))});
  const box=await gas.boundingBox(),g={id:1,x:box.x+box.width/2,y:box.y+box.height/2};
  // Rerun layout alone after CSS-only edits; keep full input verification
  // separate from slow software-WebGL gameplay on the CI host.
  if(!process.argv.includes("--layout-only")) {
  await touch("touchStart",[g]);
  await page.waitForFunction(()=>window.__game.vehicleControls?.gas===1 && window.__game.car.speed>0);
  const j={id:2,x:80,y:750};
  await touch("touchStart",[g,j]);
  await touch("touchMove",[g,{...j,x:120}]);
  await page.waitForFunction(()=>window.__game.vehicleControls?.steer>.1 && window.__game.vehicleControls.gas===1);
  await touch("touchEnd",[{...j,x:120}]);
  await page.waitForFunction(()=>window.__game.vehicleControls?.gas===1 && window.__game.vehicleControls.steer===0);
  await touch("touchCancel",[]);
  await page.waitForFunction(()=>window.__game.vehicleControls?.gas===0);
  await page.keyboard.down("s");
  await page.waitForFunction(()=>window.__game.vehicleControls?.brake===1 && Math.abs(window.__game.car.speed)<.01);
  await page.keyboard.up("s");
  await page.waitForFunction(()=>window.__game.vehicleControls?.brake===0);
  await page.getByRole("button",{name:"Toggle reverse gear"}).click();
  await page.waitForFunction(()=>window.__game.vehicleControls?.reverse===true);
  await page.keyboard.down("w");
  await page.waitForFunction(()=>window.__game.car.speed<0);
  await page.keyboard.up("w");
  await page.evaluate(()=>window.dispatchEvent(new Event("blur")));
  await page.waitForFunction(()=>window.__game.vehicleControls?.gas===0);
  }
  fs.mkdirSync("generated-artifacts/driving-pedals",{recursive:true});
  await page.screenshot({path:"generated-artifacts/driving-pedals/portrait.jpg"});
  await page.setViewportSize({width:844,height:390});
  for(const button of [gas,brake]) {
    const b=await button.boundingBox();
    assert(b.x>=0 && b.y>=0 && b.x+b.width<=844 && b.y+b.height<=390);
  }
  const map=await page.getByRole("button",{name:"Enlarge city map",exact:true}).boundingBox();
  const exit=await page.getByRole("button",{name:/^Exit Car/}).boundingBox();
  assert(exit.x+exit.width<=map.x || exit.y>=map.y+map.height,"vehicle buttons must not cover the minimap");
  await page.screenshot({path:"generated-artifacts/driving-pedals/landscape.jpg"});
  await require("./game-menu-actions.cjs")(page,"Control sensitivity");
  assert(await gas.isDisabled());
  await page.getByRole("button",{name:"Close control settings",exact:true}).click();
  await page.getByTestId("save-status").filter({hasText:"Online · progress saved"}).waitFor({timeout:60000});
  assert.deepEqual(errors,[]);assert.deepEqual(saveErrors,[]);
  console.log(process.argv.includes("--layout-only") ?
    "PASS revised portrait/landscape pedal layout, unobstructed minimap, pause and actual server saves." :
    "PASS Gas + steering multitouch, independent release/cancel, brake, keyboard, reverse gear, blur, pause, portrait/landscape and actual server saves.");
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{
  await browser?.close();
  if(id) {await pool.query("DELETE FROM properties WHERE owner_id=$1",[id]);await pool.query("DELETE FROM players WHERE id=$1",[id]);}
  await pool.end();
});
