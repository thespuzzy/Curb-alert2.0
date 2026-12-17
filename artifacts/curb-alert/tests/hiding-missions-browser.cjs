const assert = require("node:assert/strict");
const {randomBytes} = require("node:crypto");
const {execFileSync} = require("node:child_process");
const fs = require("node:fs");
const {chromium} = require("playwright");
const {Pool} = require("pg");
const base = process.env.REPLIT_DEV_DOMAIN ? `https://${process.env.REPLIT_DEV_DOMAIN}` : "http://127.0.0.1:5000";
const output = "generated-artifacts/hiding-missions";
async function main() {
  let browser, id;
  const errors=[];
  try {
    const name=`Hide${randomBytes(4).toString("hex")}`, password=randomBytes(20).toString("hex");
    const res=await fetch(`${base}/api/auth/register`,{
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name,password,look:{}}),
    });
    assert.equal(res.status,200);
    const session=await res.json();id=session.id;
    await require("./complete-tutorial.cjs")(base, session);
    browser=await chromium.launch({executablePath:execFileSync("which",["chromium"],{encoding:"utf8"}).trim(),
      headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
    const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
    await context.addInitScript(()=>localStorage.setItem("tweaker_quality","low"));
    const page=await context.newPage();
    page.on("pageerror",e=>errors.push(e.message));
    await page.goto(base);
    await page.getByPlaceholder("Your street name").fill(name);
    await page.locator('input[type="password"]').fill(password);
    await page.locator('form button[type="submit"]').click();
    await page.waitForFunction(()=>window.__game?.time>0,null,{timeout:90000});
    fs.mkdirSync(output,{recursive:true});
    await require("./game-menu-actions.cjs")(page,"Missions");
    const job=page.locator("article").filter({has:page.getByRole("heading",{name:"Valet Service",exact:true})});
    await job.getByRole("button").click();
    await page.waitForFunction(()=>window.__game.activeMissionId==="dt4");
    assert.match(await page.locator("body").innerText(),/Find and steal a car/);
    await page.evaluate(()=>{
      const e=window.__game;
      e.paused=true;
      const car=e.cars.find(c=>c.model!=="bicycle" && c.mode==="parked");
      e.enterCar(car);
      e.updateMissionGuidance();
    });
    await page.waitForFunction(()=>window.__game.navigation.active && window.__game.navigation.label.includes("Valet Service"));
    await page.screenshot({path:`${output}/mission-route-portrait.jpg`});
    await page.getByRole("button",{name:/Open.*map|Enlarge.*map/i}).click();
    await page.getByText("Route: Mission: Valet Service",{exact:true}).waitFor();
    await page.screenshot({path:`${output}/mission-map-portrait.jpg`});
    await page.getByRole("button",{name:"Close city map",exact:true}).click();
    // Controlled fixture isolates police rules without waiting for a random chase.
    await page.evaluate(()=>{
      const e=window.__game;
      e.exitCar();e.npcs=[];e.cars=[];e.state.stars=2;e.chaseMax=2;
      const bin=e.world.homeDumpster;e.x=bin.x;e.y=bin.y+10;
      e.target={type:"hide",spot:{x:bin.x,y:bin.y,kind:"dumpster"}};
    });
    await page.getByRole("button",{name:"Hide in dumpster",exact:true}).dispatchEvent("pointerdown");
    await page.waitForFunction(()=>window.__game.hiding?.kind==="dumpster");
    await page.getByRole("status").filter({hasText:"Hidden in dumpster"}).waitFor();
    await page.screenshot({path:`${output}/hidden-portrait.jpg`});
    await page.evaluate(()=>{const e=window.__game;e.updateWanted(9.1);e.computeTarget();});
    assert.equal(await page.evaluate(()=>window.__game.state.stars),1);
    await page.getByRole("button",{name:"Leave hiding place",exact:true}).dispatchEvent("pointerdown");
    assert.equal(await page.evaluate(()=>window.__game.hiding),null);
    await page.setViewportSize({width:844,height:390});
    await require("./game-menu-actions.cjs")(page,"Missions");
    await page.getByRole("heading",{name:"Valet Service",exact:true}).waitFor();
    await page.screenshot({path:`${output}/missions-landscape.jpg`});
    assert.deepEqual(errors,[]);
    console.log("PASS: real login, mission selection, car-triggered route, enlarged map, hide/leave controls, wanted decay, portrait/landscape; no page errors.");
  } finally {
    await browser?.close();
    if(id) {
      const pool=new Pool({connectionString:process.env.DATABASE_URL});
      try {
        await pool.query("DELETE FROM properties WHERE owner_id=$1",[id]);
        await pool.query("DELETE FROM players WHERE id=$1",[id]);
      } finally {await pool.end();}
    }
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
