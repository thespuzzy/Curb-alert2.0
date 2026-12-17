const assert = require("node:assert/strict");
const {randomBytes} = require("node:crypto");
const {execFileSync} = require("node:child_process");
const fs = require("node:fs");
const {chromium} = require("playwright");
const {Pool} = require("pg");
const base = process.env.REPLIT_DEV_DOMAIN ? `https://${process.env.REPLIT_DEV_DOMAIN}` : "http://127.0.0.1:5000";
const output = "generated-artifacts/third-person";
async function main() {
  let browser,id;
  const errors=[],syncFailures=[];
  try {
    const name=`Cam${randomBytes(4).toString("hex")}`,password=randomBytes(20).toString("hex");
    const res=await fetch(`${base}/api/auth/register`,{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({name,password,look:{}})});
    assert.equal(res.status,200);const session=await res.json();id=session.id;
    await require("./complete-tutorial.cjs")(base, session);
    browser=await chromium.launch({executablePath:execFileSync("which",["chromium"],{encoding:"utf8"}).trim(),
      headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--use-angle=swiftshader","--enable-unsafe-swiftshader",
        "--disable-background-timer-throttling","--disable-renderer-backgrounding"]});
    const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
    await context.addInitScript(()=>{
      // Existing overhead preferences must not override third-person-only play.
      localStorage.setItem("tweaker_cam","far");
      localStorage.setItem("tweaker_quality","low");
      localStorage.setItem("tweaker_tips_v2","1");
    });
    const page=await context.newPage();
    page.on("pageerror",e=>errors.push(e.message));
    page.on("response",r=>{if(r.url().endsWith("/api/sync") && r.status()!==200)syncFailures.push(r.status());});
    await page.goto(base);
    await page.getByPlaceholder("Your street name").fill(name);
    await page.locator('input[type="password"]').fill(password);
    await page.locator('form button[type="submit"]').click();
    await page.getByRole("button",{name:"Recenter third-person camera"}).waitFor({timeout:90000});
    await page.waitForFunction(()=>window.__game?.time>.6,null,{timeout:60000});
    // Pointer input is real UI input. Never mutate engine state in a secure replay test.
    const cdp=await context.newCDPSession(page);
    await page.evaluate(()=>{
      window.__pointerTrace=[];
      for(const name of ["pointerdown","pointerup","pointercancel","lostpointercapture"]) {
        window.addEventListener(name,e=>window.__pointerTrace.push({
          type:name,id:e.pointerId,x:e.clientX,y:e.clientY,target:e.target.tagName,
          input:{...window.__game.input},
        }),true);
      }
    });
    const touch=(type,points)=>cdp.send("Input.dispatchTouchEvent",{type,touchPoints:points.map(p=>({
      id:p.id,x:p.x,y:p.y,radiusX:4,radiusY:4,force:1,
    }))});
    const readInput=()=>page.evaluate(()=>({...window.__game.input}));
    const angle=i=>Math.atan2(i.y,i.x);
    const difference=(a,b)=>Math.abs(Math.atan2(Math.sin(a-b),Math.cos(a-b)));
    const waitFrames=async(seconds=.2)=>{
      const t=await page.evaluate(()=>window.__game.time);
      try {
        await page.waitForFunction(t=>window.__game.time>t, t+seconds,{timeout:60000});
      } catch(error) {
        console.log("Frame timeout",await page.evaluate(()=>({
          time:window.__game?.time,paused:window.__game?.paused,
          saves:window.__game?.saves.status,body:document.body.innerText,
        })),{errors,syncFailures});
        throw error;
      }
    };
    await touch("touchStart",[{id:1,x:100,y:720}]);
    await touch("touchMove",[{id:1,x:100,y:670}]);
    await waitFrames();
    const before=await readInput();
    assert(Math.hypot(before.x,before.y)>.9,"forward stick must drive camera-relative input");
    await touch("touchStart",[{id:1,x:100,y:670},{id:2,x:220,y:440}]);
    await touch("touchMove",[{id:1,x:100,y:670},{id:2,x:350,y:440}]);
    await waitFrames(.55);
    const after=await readInput();
    assert(difference(angle(after),angle(before))>.25,"look drag must rotate movement while the other thumb stays on the stick");
    // CDP touchEnd lists the contact being released, not the remaining contact.
    await touch("touchEnd",[{id:2,x:350,y:440}]);
    await waitFrames(.1);
    const remaining=await readInput();
    if(Math.hypot(...Object.values(remaining))<=.9) console.log(await page.evaluate(()=>({
      trace:window.__pointerTrace,status:window.__game.saves.status,paused:window.__game.paused,input:window.__game.input,
    })));
    assert(Math.hypot(...Object.values(remaining))>.9,"releasing look finger must not stop movement");
    await touch("touchEnd",[]);
    await page.waitForFunction(()=>Math.hypot(window.__game.input.x,window.__game.input.y)===0);
    await page.keyboard.down("w");await waitFrames(.1);
    const keyboard=await readInput();
    assert(Math.hypot(keyboard.x,keyboard.y)>.9);
    await page.keyboard.up("w");
    await page.waitForFunction(()=>Math.hypot(window.__game.input.x,window.__game.input.y)===0);
    await page.getByRole("button",{name:"Recenter third-person camera"}).click();
    fs.mkdirSync(output,{recursive:true});
    await waitFrames(.3);
    await page.screenshot({path:`${output}/third-person-portrait.jpg`});
    // Pointer cancellation and focus loss must not leave a stuck joystick.
    await touch("touchStart",[{id:3,x:100,y:720}]);
    await touch("touchMove",[{id:3,x:140,y:720}]);await waitFrames(.1);
    await touch("touchCancel",[]);
    await page.waitForFunction(()=>Math.hypot(window.__game.input.x,window.__game.input.y)===0);
    await page.keyboard.down("w");await waitFrames(.1);
    await page.evaluate(()=>window.dispatchEvent(new Event("blur")));
    await page.waitForFunction(()=>Math.hypot(window.__game.input.x,window.__game.input.y)===0);
    await page.keyboard.up("w");
    await page.setViewportSize({width:844,height:390});
    const button=page.getByRole("button",{name:"Recenter third-person camera"});
    const bounds=await button.boundingBox();
    assert(bounds.x>=0 && bounds.y>=0 && bounds.x+bounds.width<=845 && bounds.y+bounds.height<=391);
    await page.screenshot({path:`${output}/third-person-landscape.jpg`});
    assert.equal(await page.getByTitle("Camera (tap for third-person)",{exact:true}).count(),0);
    await page.getByTestId("save-status").filter({hasText:"Online · progress saved"}).waitFor({timeout:60000});
    assert.deepEqual(errors,[]);
    assert.deepEqual(syncFailures,[],"all actual movement must save through authoritative replay");
    console.log("PASS: third-person ignores old overhead preferences; two-thumb movement/look, keyboard, recenter, cancellation, blur, portrait/landscape and real saves.");
  } finally {
    await browser?.close();
    if(id) {
      const pool=new Pool({connectionString:process.env.DATABASE_URL});
      try {await pool.query("DELETE FROM properties WHERE owner_id=$1",[id]);await pool.query("DELETE FROM players WHERE id=$1",[id]);}
      finally{await pool.end();}
    }
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
