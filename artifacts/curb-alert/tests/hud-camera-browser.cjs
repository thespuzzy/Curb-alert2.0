const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { chromium } = require("playwright");
const { Pool } = require("pg");
const fs = require("node:fs");
if (process.env.REPLIT_DEPLOYMENT === "1") throw new Error("Development fixtures only");
const base = `https://${process.env.REPLIT_DEV_DOMAIN}`;
const pool = new Pool({connectionString:process.env.DATABASE_URL});
let browser, page, id;
const syncFailures=[];
(async()=>{
  const name=`Hud${randomBytes(4).toString("hex")}`,password=randomBytes(16).toString("hex");
  const r=await fetch(`${base}/api/auth/register`,{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({name,password,look:{}})});
  assert.equal(r.status,200);
  const s=await r.json();id=s.id;
  await require("./complete-tutorial.cjs")(base,s);
  browser=await chromium.launch({
    executablePath:execFileSync("which",["chromium"],{encoding:"utf8"}).trim(),
    args:["--no-sandbox","--disable-dev-shm-usage","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
  await context.addInitScript(()=>{
    localStorage.setItem("tweaker_quality","low");
    localStorage.setItem("tweaker_tips_v2","1");
    // Software WebGL startup can block the browser thread past real-device
    // network deadlines. This UI fixture alone allows that extra startup time;
    // application save concurrency, rejection and retry rules stay unchanged.
    const timeout=AbortSignal.timeout.bind(AbortSignal);
    AbortSignal.timeout=ms=>timeout(ms===10000?60000:ms);
  });
  page=await context.newPage();
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("response",async r=>{
    if(r.url().endsWith("/api/sync") && r.status()!==200) {
      const body=await r.json().catch(()=>({}));
      syncFailures.push({status:r.status(),code:body.code,error:body.error});
    }
  });
  await page.goto(base);
  await page.getByPlaceholder("Your street name").fill(name);
  await page.locator("input[type=password]").fill(password);
  await page.locator("form").getByRole("button",{name:"LOG IN",exact:true}).click();
  await page.getByRole("button",{name:"Menu",exact:true}).waitFor({timeout:60000});
  await page.waitForFunction(()=>window.__game?.time>0,{},{timeout:60000});
  fs.mkdirSync("generated-artifacts/hud-camera",{recursive:true});
  const health=page.getByRole("progressbar",{name:"Health",exact:true});
  await health.waitFor();
  assert.equal(await page.getByRole("button",{name:"Recenter third-person camera",exact:true}).count(),0);
  assert.equal(await page.getByText("Follow player",{exact:true}).count(),0);
  const visual=page.getByTestId("camera-stick-visual");
  assert.equal(await visual.count(),0);
  await page.waitForFunction(()=>{
    const rotation=parseFloat(document.querySelector('[aria-label="Compass"] svg').style.transform.slice(7));
    const north=(-Math.PI/2-window.__game.angle)*180/Math.PI;
    return Math.abs(rotation-north)<1;
  });
  for(const viewport of [{width:390,height:844},{width:844,height:390}]) {
    await page.setViewportSize(viewport);
    await page.waitForFunction(({w,h})=>document.querySelector("canvas[aria-label^='Game world']").width>0 &&
      window.innerWidth===w && window.innerHeight===h,{w:viewport.width,h:viewport.height});
    const map=await page.getByRole("button",{name:"Enlarge city map"}).boundingBox();
    const cash=await page.getByTestId("cash-hud").boundingBox();
    const hp=await health.boundingBox();
    assert(map.x>viewport.width/2 && map.y<32,"minimap in top right");
    assert(cash.x>viewport.width/2 && cash.y>=map.y+map.height,"cash directly below map");
    assert.equal(await page.getByTestId("cash-hud").evaluate(e=>getComputedStyle(e).backgroundColor),"rgba(0, 0, 0, 0)","cash has no bulky background panel");
    assert(await page.getByTestId("cash-hud").getByText(/ENERGY:.*\/ 100/).isVisible());
    const compass=await page.getByLabel("Compass",{exact:true}).boundingBox();
    assert(Math.abs(compass.x+compass.width/2-viewport.width/2)<2 && compass.y<32,"compass at top center");
    assert.notEqual(await page.getByRole("button",{name:"Enlarge city map"}).locator("canvas").evaluate(c=>getComputedStyle(c).borderRadius),"0px","round map");
    const compassArrow=page.getByLabel("Compass",{exact:true}).locator("svg");
    const before=await compassArrow.getAttribute("style");
    const start={x:viewport.width*.75,y:viewport.height*.5};
    await page.mouse.move(start.x,start.y);await page.mouse.down();
    const ring=await visual.boundingBox();
    assert(ring,"camera stick visible during an open-space touch");
    assert(Math.abs(ring.x+55-start.x)<1 && Math.abs(ring.y+55-start.y)<1);
    await page.mouse.move(start.x+35,start.y,{steps:5});
    await page.waitForFunction(old=>document.querySelector('[aria-label="Compass"] svg').getAttribute("style")!==old,before);
    // Hold the stick in its deadzone while capturing, so screenshot time does
    // not arbitrarily orbit the camera into a nearby building.
    await page.mouse.move(start.x+2,start.y);
    await page.waitForTimeout(250);
    await page.screenshot({path:`generated-artifacts/hud-camera/${viewport.width}-active.jpg`});
    await page.mouse.up();assert.equal(await visual.count(),0);
    const after=await compassArrow.getAttribute("style");
    await page.waitForTimeout(350);
    assert.equal(await compassArrow.getAttribute("style"),after,"release stops camera rotation");
    const punch=await page.getByRole("button",{name:/PUNCH/}).boundingBox();
    assert.match(await page.evaluate(p=>document.elementFromPoint(p.x+p.width/2,p.y+p.height/2)?.closest("button")?.textContent,punch),/PUNCH/,"actions stay above camera touch zone");
    assert(cash.height<150,"default status is compact");
    assert(hp.x>viewport.width*.3 && hp.x+hp.width<viewport.width*.7,"health under central character");
    assert(hp.y>viewport.height*.5 && hp.y+hp.height<viewport.height,"health projected beneath character");
    assert.equal(await page.getByTestId("player-health").getAttribute("aria-valuenow"),String(Math.round(await page.evaluate(()=>window.__game.state.health))));
    const zoom=page.getByRole("button",{name:"Zoom in minimap",exact:true});
    await zoom.tap();
    await page.getByRole("button",{name:"Zoom out minimap",exact:true}).tap();
    assert.equal(await page.getByText("Player status",{exact:true}).count(),0);
    await page.screenshot({path:`generated-artifacts/hud-camera/${viewport.width}.jpg`});
  }
  await page.getByRole("button",{name:"Enlarge city map"}).tap();
  await page.getByRole("dialog",{name:/City map/i}).waitFor();
  await page.keyboard.press("Escape");
  // Held input must keep a stable world direction while the camera turns behind it.
  await page.locator("canvas[aria-label^='Game world']").focus();
  const start=await page.evaluate(()=>({x:window.__game.x,y:window.__game.y}));
  await page.keyboard.down("d");
  await page.waitForFunction(p=>Math.hypot(window.__game.x-p.x,window.__game.y-p.y)>20,start,{timeout:10000});
  await page.keyboard.up("d");
  assert.deepEqual(errors,[]);
  assert.deepEqual(syncFailures,[]);
  await page.getByRole("button",{name:"Menu",exact:true}).tap();
  await page.getByRole("dialog",{name:"Game menu"}).waitFor();
  assert.equal(await visual.count(),0);
  await page.keyboard.press("Escape");
  console.log("PASS real login, reference portrait/landscape HUD, round upper-right map, cash/energy beneath map, live north compass centered, floating right camera stick, no follow button, independent actions/menu, health anchor, zoom/expand, status, walking and error-free saving.");
})().catch(async e=>{
  console.error(e);
  if(syncFailures.length) console.error("Save response failures:",syncFailures);
  if(page) {
    fs.mkdirSync("generated-artifacts/hud-camera",{recursive:true});
    await page.screenshot({path:"generated-artifacts/hud-camera/failure.jpg"}).catch(()=>{});
  }
  process.exitCode=1;
}).finally(async()=>{
  await browser?.close();
  if(id) await pool.query("DELETE FROM players WHERE id=$1",[id]);
  await pool.end();
});
