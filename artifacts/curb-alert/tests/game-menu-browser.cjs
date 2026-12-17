// Verify the real menu without depending on WebGL or player save lifecycles.
const assert=require("node:assert/strict");
const {execFileSync}=require("node:child_process");
const {chromium}=require("playwright");
const {build}=require("esbuild");
const fs=require("node:fs");
const labels=["Friends","Customize character","Graphics quality","Control sensitivity","Audio settings","Route home",
  "Missions","Skills","Inventory","My properties","Leaderboard","Help"];
(async()=>{
  const base=`https://${process.env.REPLIT_DEV_DOMAIN}`;
  const html=await (await fetch(base)).text();
  const styles=[...html.matchAll(/<link[^>]+href="([^"]+\.css[^"]*)"/g)].map(m=>m[1].replaceAll("&amp;","&"));
  assert(styles.length,"use actual generated application styles");
  const css=(await Promise.all(styles.map(async url=>(await fetch(new URL(url,base))).text()))).join("\n");
  const result=await build({stdin:{contents:`
    import React,{StrictMode,useState,useEffect} from "react";
    import {createRoot} from "react-dom/client";
    import GameMenu from "./src/components/GameMenu";
    const labels=${JSON.stringify(labels)};
    window.calls=[];window.transitions=[];
    function App(){
      const [open,setOpen]=useState(false),[tick,setTick]=useState(0);
      useEffect(()=>{const t=setInterval(()=>setTick(n=>n+1),100);return()=>clearInterval(t);},[]);
      return <GameMenu open={open} onOpenChange={v=>{window.transitions.push(v);setOpen(v);}}
        items={labels.map((label,i)=>({id:String(i),label,
          detail:i===2?"Current: LOW · tap to change":undefined,
          onSelect:()=>{window.calls.push({label,tick,closed:window.transitions.at(-1)===false});}}))}/>;
    }
    createRoot(document.getElementById("root")).render(<StrictMode><App/></StrictMode>);
  `,resolveDir:process.cwd(),loader:"tsx"},bundle:true,write:false,format:"iife",jsx:"automatic",
    define:{"process.env.NODE_ENV":'"development"'}});
  const browser=await chromium.launch({executablePath:execFileSync("which",["chromium"],{encoding:"utf8"}).trim(),
    args:["--no-sandbox","--disable-dev-shm-usage"]});
  try {
    fs.mkdirSync("generated-artifacts/game-menu",{recursive:true});
    for(const viewport of [{width:390,height:844},{width:844,height:390}]) {
      const page=await browser.newPage({viewport,hasTouch:true}),errors=[];
      page.on("pageerror",e=>errors.push(e.message));
      await page.setContent('<style>body{margin:0;background:#163331;color:white;font-family:sans-serif}</style><div id="root"></div>');
      await page.addStyleTag({content:css});
      await page.addScriptTag({content:result.outputFiles[0].text});
      const menu=page.getByRole("button",{name:"Menu",exact:true});
      const dialog=page.getByRole("dialog",{name:"Game menu",exact:true});
      await menu.waitFor();
      assert.equal(await page.getByRole("button").count(),1,"only one closed navigation button");
      await menu.tap();
      await dialog.waitFor();
      assert.equal(await menu.getAttribute("aria-expanded"),"true");
      const close=page.getByRole("button",{name:"Close game menu"});
      await close.evaluate(el=>el.focus());
      await page.keyboard.press("Shift+Tab");
      assert.equal(await page.evaluate(()=>document.activeElement.textContent.trim()),"Help");
      await page.keyboard.press("Tab");
      assert.equal(await close.evaluate(el=>el===document.activeElement),true);
      await page.keyboard.press("Escape");
      await dialog.waitFor({state:"hidden"});
      assert.equal(await menu.evaluate(el=>el===document.activeElement),true);
      for(const label of labels) {
        await menu.tap();
        const item=dialog.getByRole("button",{name:label,exact:label!=="Graphics quality"});
        await item.scrollIntoViewIfNeeded();
        await item.tap();
        await dialog.waitFor({state:"hidden"});
      }
      const calls=await page.evaluate(()=>window.calls);
      assert.deepEqual(calls.map(c=>c.label),labels);
      assert(calls.every(c=>c.closed),"menu closes before calling every action");
      assert(calls.some(c=>c.tick>0),"callbacks remain current during HUD-like rerenders");
      await menu.tap();
      const bounds=await dialog.boundingBox();
      assert(bounds.x>=0 && bounds.y>=0 && bounds.x+bounds.width<=viewport.width+1 &&
        bounds.y+bounds.height<=viewport.height+1,`menu stays in viewport: ${JSON.stringify({viewport,bounds})}`);
      await dialog.getByRole("button",{name:"Help",exact:true}).scrollIntoViewIfNeeded();
      await page.screenshot({path:`generated-artifacts/game-menu/${viewport.width}.jpg`});
      await page.touchscreen.tap(1,1);
      await dialog.waitFor({state:"hidden"});
      assert.deepEqual(errors,[]);
      await page.close();
    }
    console.log("PASS single Menu button, all 12 actions, current callbacks, close-before-action, focus trap/restore, Escape, touch backdrop, scroll and portrait/landscape bounds.");
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
