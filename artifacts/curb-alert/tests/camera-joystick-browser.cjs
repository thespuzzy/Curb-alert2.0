// Isolated real touch controls; no WebGL/server-save timing can mask input bugs.
const assert=require("node:assert/strict"),fs=require("node:fs");
const {execFileSync}=require("node:child_process");
const {chromium}=require("playwright"),{build}=require("esbuild");
(async()=>{
  const base=`https://${process.env.REPLIT_DEV_DOMAIN}`;
  const html=await(await fetch(base)).text();
  const styles=[...html.matchAll(/<link[^>]+href="([^"]+\.css[^"]*)"/g)].map(m=>m[1].replaceAll("&amp;","&"));
  assert(styles.length);
  const css=(await Promise.all(styles.map(async s=>(await fetch(new URL(s,base))).text()))).join("\n");
  const bundle=await build({stdin:{contents:`
    import React,{StrictMode,useEffect,useState} from "react";
    import {createRoot} from "react-dom/client";
    import CameraJoystick from "./src/components/CameraJoystick";
    import DrivingPedals from "./src/components/DrivingPedals";
    import {ThirdPersonLook} from "./src/lib/game/third-person-controls";
    let axes={x:0,y:0};const look=new ThirdPersonLook();
    window.read=()=>({...axes,heading:look.heading,elevation:look.elevation,freeLook:look.freeLook,
      gas:window.gas,left:window.leftHeld});
    function App(){
      const [disabled,setDisabled]=useState(false),[mounted,setMounted]=useState(true),[tick,setTick]=useState(0);
      window.disable=setDisabled;window.mount=setMounted;
      useEffect(()=>{const t=setInterval(()=>setTick(n=>n+1),100);return()=>clearInterval(t);},[]);
      useEffect(()=>{let raf,last=performance.now();const run=t=>{
        look.stick(axes,Math.min(.1,(t-last)/1000));last=t;raf=requestAnimationFrame(run);
      };raf=requestAnimationFrame(run);return()=>cancelAnimationFrame(raf);},[]);
      return <>
        {mounted&&<CameraJoystick disabled={disabled} onChange={v=>{axes=v;window.callbackTick=tick;}}/>}
        <div data-testid="left" style={{position:"fixed",left:15,bottom:15,width:100,height:100}}
          onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);window.leftHeld=true;}}
          onPointerUp={()=>window.leftHeld=false} onPointerCancel={()=>window.leftHeld=false}>MOVE</div>
        <DrivingPedals reverse={false} onToggleReverse={()=>{}} onGasChange={v=>window.gas=v} onBrakeChange={()=>{}}/>
      </>;
    }
    createRoot(document.getElementById("root")).render(<StrictMode><App/></StrictMode>);
  `,resolveDir:process.cwd(),loader:"tsx"},bundle:true,write:false,jsx:"automatic",format:"iife",
    define:{"process.env.NODE_ENV":'"development"'}});
  const browser=await chromium.launch({executablePath:execFileSync("which",["chromium"],{encoding:"utf8"}).trim(),
    args:["--no-sandbox","--disable-dev-shm-usage"]});
  try {
    fs.mkdirSync("generated-artifacts/camera-joystick",{recursive:true});
    for(const viewport of [{width:390,height:844},{width:844,height:390}]) {
      const page=await browser.newPage({viewport,hasTouch:true}),errors=[];
      page.on("pageerror",e=>errors.push(e.message));
      await page.setContent('<style>body{margin:0;background:#19382f;color:white}</style><div id="root"></div>');
      await page.addStyleTag({content:css});
      await page.addScriptTag({content:bundle.outputFiles[0].text});
      const stick=page.getByRole("button",{name:"Camera joystick",exact:true});
      const box=await stick.boundingBox();
      assert.equal(box.x,viewport.width/2);
      assert.equal(box.y,0);
      assert.equal(box.height,viewport.height);
      const visual=page.getByTestId("camera-stick-visual");
      assert.equal(await visual.count(),0,"camera stick hidden until touched");
      const gasBox=await page.getByRole("button",{name:"Gas",exact:true}).boundingBox();
      const reverseBox=await page.getByRole("button",{name:"Toggle reverse gear"}).boundingBox();
      assert.equal(await page.evaluate(p=>document.elementFromPoint(p.x+p.width/2,p.y+p.height/2)?.closest("button")?.getAttribute("aria-label"),gasBox),"Gas");
      assert.equal(await page.evaluate(p=>document.elementFromPoint(p.x+p.width/2,p.y+p.height/2)?.closest("button")?.getAttribute("aria-label"),reverseBox),"Toggle reverse gear");
      for(const point of [
        {x:viewport.width*.55,y:40},
        {x:viewport.width*.78,y:viewport.height*.35},
        {x:viewport.width-12,y:viewport.height*.55},
        {x:viewport.width/2+8,y:viewport.height-40},
      ]) {
        assert.equal(await page.evaluate(p=>document.elementFromPoint(p.x,p.y)?.closest("button")?.getAttribute("aria-label"),point),"Camera joystick",`sample must be open space at ${point.x},${point.y}`);
        await page.mouse.move(point.x,point.y);await page.mouse.down();
        const ring=await visual.boundingBox();
        assert(Math.abs(ring.x+ring.width/2-point.x)<1 && Math.abs(ring.y+ring.height/2-point.y)<1,"floating origin follows the touch");
        await page.mouse.move(point.x+(point.x>viewport.width-40?-35:35),point.y);
        await page.waitForFunction(()=>Math.abs(window.read().x)>.5);
        await page.mouse.up();
        assert.equal(await visual.count(),0,"release hides floating stick");
      }
      const cx=box.x+box.width/2,cy=box.y+box.height/2;
      await page.mouse.move(cx,cy);await page.mouse.down();await page.mouse.move(cx+35,cy);
      await page.waitForFunction(()=>window.read().x>.5);
      const a=await page.evaluate(()=>window.read().heading);
      await page.waitForFunction(h=>window.read().heading-h>.12,a);
      const b=await page.evaluate(()=>window.read().heading);
      await page.waitForFunction(h=>window.read().heading-h>.12,b);
      assert((await page.evaluate(()=>window.callbackTick))>0,"fresh callbacks after parent rerenders");
      await page.mouse.up();
      assert.equal((await page.evaluate(()=>window.read())).x,0);
      assert.equal(await visual.count(),0);
      await stick.focus();await page.keyboard.down("ArrowUp");
      await page.waitForFunction(()=>window.read().y<0);
      await page.keyboard.up("ArrowUp");assert.equal((await page.evaluate(()=>window.read())).y,0);
      assert.equal(await visual.count(),0,"keyboard release hides stick");
      await page.keyboard.down("ArrowRight");
      await page.evaluate(()=>window.dispatchEvent(new Event("blur")));
      assert.equal((await page.evaluate(()=>window.read())).x,0);
      await page.keyboard.up("ArrowRight");
      await page.mouse.move(cx,cy);await page.mouse.down();await page.mouse.move(cx+35,cy);
      await stick.dispatchEvent("pointerup",{pointerId:99,pointerType:"touch"});
      assert((await page.evaluate(()=>window.read())).x>0,"another finger cannot release camera");
      await stick.dispatchEvent("pointercancel",{pointerId:1,pointerType:"mouse"});
      assert.equal((await page.evaluate(()=>window.read())).x,0);
      await page.mouse.up();
      await page.mouse.move(cx,cy);await page.mouse.down();await page.mouse.move(cx+35,cy);
      await page.evaluate(()=>window.disable(true));
      await page.waitForFunction(()=>window.read().x===0);
      assert(await stick.isDisabled());await page.mouse.up();
      await page.evaluate(()=>window.disable(false));
      await page.waitForFunction(()=>!document.querySelector('[aria-label="Camera joystick"]').disabled);
      // True simultaneous touches: left movement, camera, and gas stay independent.
      const cdp=await page.context().newCDPSession(page);
      const left={x:50,y:viewport.height-50,id:1},camera={x:cx,y:cy,id:2},
        gas={x:gasBox.x+gasBox.width/2,y:gasBox.y+gasBox.height/2,id:3};
      await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[left,camera,gas]});
      const turned={...camera,x:cx+35};
      await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[left,turned,gas]});
      await page.waitForFunction(()=>window.read().x>.5 && window.read().gas && window.read().left);
      await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[turned]});
      await page.waitForFunction(()=>window.read().x===0 && window.read().gas && window.read().left);
      await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
      await page.waitForFunction(()=>!window.read().gas && !window.read().left);
      await page.screenshot({path:`generated-artifacts/camera-joystick/${viewport.width}.jpg`});
      await page.mouse.move(cx,cy);await page.mouse.down();await page.mouse.move(cx+35,cy);
      await page.evaluate(()=>window.mount(false));await stick.waitFor({state:"hidden"});
      assert.equal((await page.evaluate(()=>window.read())).x,0);
      await page.mouse.up();assert.deepEqual(errors,[]);
      await page.close();
    }
    console.log("PASS floating camera joystick: entire right half, touch-centered origins, hidden on release, continuous turning, fresh callbacks, pointer cancel/second-finger isolation, blur/disable/unmount reset, keyboard, simultaneous movement+look+gas and usable pedals in portrait/landscape.");
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
