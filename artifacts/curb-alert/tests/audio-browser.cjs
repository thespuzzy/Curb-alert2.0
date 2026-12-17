// Real application/audio graph: touch unlock, menu-only music, persistent controls and gameplay.
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { chromium } = require("playwright");
const { Pool } = require("pg");
const fs = require("node:fs");
if (process.env.REPLIT_DEPLOYMENT === "1") throw new Error("Development fixtures only");
const base = `https://${process.env.REPLIT_DEV_DOMAIN}`;
const pool = new Pool({connectionString:process.env.DATABASE_URL});
let browser, id;
function instrumentAudio() {
  const Native = window.AudioContext;
  window.__audioContexts = [];
  window.AudioContext = class extends Native {
    constructor(...args) {
      super(...args);
      this.tracked = [];
      window.__audioContexts.push(this);
    }
    createOscillator() {
      const o = super.createOscillator(), stop = o.stop.bind(o);
      this.tracked.push(o);
      o.stop = when => {
        if (when === undefined) o.stoppedNow = true;
        else o.endsAt = when;
        return stop(when);
      };
      return o;
    }
    createDynamicsCompressor() {
      const node = super.createDynamicsCompressor();
      this.meter = super.createAnalyser();
      node.connect(this.meter);
      return node;
    }
  };
}
(async()=>{
  const name = `Audio${randomBytes(4).toString("hex")}`, password = randomBytes(16).toString("hex");
  const r = await fetch(`${base}/api/auth/register`, {method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({name,password,look:{}})});
  assert.equal(r.status,200);
  const session = await r.json(); id = session.id;
  await require("./complete-tutorial.cjs")(base,session);
  browser = await chromium.launch({
    executablePath:execFileSync("which",["chromium"],{encoding:"utf8"}).trim(),
    args:["--no-sandbox","--disable-dev-shm-usage","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
  const context = await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
  await context.addInitScript(instrumentAudio);
  await context.addInitScript(()=>localStorage.setItem("tweaker_quality","low"));
  const page = await context.newPage(), errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.goto(base);
  await page.getByPlaceholder("Your street name").waitFor();
  assert.equal(await page.evaluate(()=>window.__audioContexts.length),1,"audio automatically attempts startup before a gesture");
  await page.getByRole("button",{name:"Audio",exact:true}).tap();
  const dialog=page.getByRole("dialog",{name:"Audio settings",exact:true});
  await dialog.waitFor();
  await page.waitForFunction(()=>window.__audioContexts.at(-1)?.state==="running");
  await page.waitForFunction(()=>{
    const ctx=window.__audioContexts.at(-1), b=new Float32Array(2048);
    ctx.meter.getFloatTimeDomainData(b);
    return b.some(n=>Math.abs(n)>0.0001);
  });
  assert.equal(await page.evaluate(()=>window.__audioContexts.length),1,"one shared live audio context");
  const slider=async(label,value)=>{
    await page.getByRole("slider",{name:label,exact:true}).evaluate((el,v)=>{
      const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set;
      setter.call(el,String(v)); el.dispatchEvent(new Event("input",{bubbles:true}));
      el.dispatchEvent(new Event("change",{bubbles:true}));
    },value);
  };
  await slider("Sound effects",42);
  await slider("Menu music",18);
  await page.getByRole("checkbox",{name:"Mute all audio"}).check();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem("tweaker_audio")).muted===true);
  assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem("tweaker_audio"))),
    {muted:true,effects:42,music:18});
  await page.waitForFunction(()=>{
    const ctx=window.__audioContexts.at(-1),b=new Float32Array(2048);
    ctx.meter.getFloatTimeDomainData(b);
    return b.every(n=>Math.abs(n)<0.00001);
  });
  await page.keyboard.press("Escape");
  await dialog.waitFor({state:"hidden"});
  await page.reload();
  await page.getByRole("button",{name:"Audio",exact:true}).tap();
  await dialog.waitFor();
  assert.equal(await page.getByRole("slider",{name:"Sound effects",exact:true}).inputValue(),"42");
  assert.equal(await page.getByRole("slider",{name:"Menu music",exact:true}).inputValue(),"18");
  assert(await page.getByRole("checkbox",{name:"Mute all audio"}).isChecked());
  await slider("Sound effects",0);
  await page.getByRole("button",{name:"Enable & test sound",exact:true}).tap();
  assert.equal(await page.getByRole("checkbox",{name:"Mute all audio"}).isChecked(),false);
  assert.equal(await page.getByRole("slider",{name:"Sound effects",exact:true}).inputValue(),"65");
  assert.equal(await page.getByRole("slider",{name:"Menu music",exact:true}).inputValue(),"18");
  await page.getByText("Audio is running.",{exact:false}).waitFor();
  await page.waitForFunction(()=>{
    const ctx=window.__audioContexts.at(-1), b=new Float32Array(2048);
    ctx.meter.getFloatTimeDomainData(b);
    return b.some(n=>Math.abs(n)>0.0001);
  });
  await page.keyboard.press("Escape");
  await page.getByPlaceholder("Your street name").fill(name);
  await page.locator("input[type=password]").fill(password);
  await page.locator("form").getByRole("button",{name:"LOG IN",exact:true}).click();
  const menu=page.getByRole("button",{name:"Menu",exact:true});
  await menu.waitFor({timeout:60000});
  await page.waitForFunction(()=>window.__game?.time>0,{},{timeout:60000});
  await page.waitForFunction(()=>{
    const ctx=window.__audioContexts.at(-1);
    return ctx.tracked.slice(2).every(o=>o.stoppedNow || o.endsAt < ctx.currentTime);
  });
  // The service marks every active music note stopped immediately on gameplay entry.
  const oldNotes=await page.evaluate(()=>window.__audioContexts.at(-1).tracked.length);
  await menu.tap();
  const gameMenu=page.getByRole("dialog",{name:"Game menu",exact:true});
  await gameMenu.waitFor();
  await page.waitForFunction(n=>window.__audioContexts.at(-1).tracked.length>n,oldNotes);
  await gameMenu.getByRole("button",{name:"Audio settings",exact:true}).tap();
  await dialog.waitFor();
  assert.equal(await page.evaluate(()=>window.__game.paused),true,"audio settings pause gameplay");
  fs.mkdirSync("generated-artifacts/audio",{recursive:true});
  for (const viewport of [{width:390,height:844},{width:844,height:390}]) {
    await page.setViewportSize(viewport);
    const box=await dialog.boundingBox();
    assert(box.y>=0 && box.y+box.height<=viewport.height+1,"audio panel fits viewport");
    const close=page.getByRole("button",{name:"Close audio settings",exact:true}).first();
    await close.focus(); await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Tab");
    assert(await close.evaluate(el=>el===document.activeElement),"keyboard focus trapped");
    await page.screenshot({path:`generated-artifacts/audio/${viewport.width}.jpg`});
  }
  await page.keyboard.press("Escape");
  await dialog.waitFor({state:"hidden"});
  assert.equal(await page.evaluate(()=>window.__game.paused),false,"game resumes after audio dialog");
  await page.waitForFunction(()=>{
    const ctx=window.__audioContexts.at(-1);
    return ctx.tracked.slice(2).every(o=>o.stoppedNow || o.endsAt < ctx.currentTime);
  });
  // A real street movement produces an actual synthesized footstep, not only a UI callback.
  await page.evaluate(()=>{window.__game.input={x:0,y:0};});
  const start=await page.evaluate(()=>window.__audioContexts.at(-1).tracked.length);
  await page.keyboard.down("w");
  await page.waitForFunction(n=>window.__audioContexts.at(-1).tracked.length>n,start,{timeout:10000});
  await page.keyboard.up("w");
  assert.deepEqual(errors,[]);
  console.log("PASS actual Web Audio output, touch unlock, mute silence, separate persistent volumes, Menu → Audio settings, portrait/landscape bounds, focus trap, paused/resumed gameplay, footsteps and no browser errors.");
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{
  await browser?.close();
  if(id) await pool.query("DELETE FROM players WHERE id=$1",[id]);
  await pool.end();
});
