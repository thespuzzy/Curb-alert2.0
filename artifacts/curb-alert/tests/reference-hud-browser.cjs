// Exercise the actual HUD without coupling layout assertions to software WebGL.
const assert=require("node:assert/strict"),fs=require("node:fs");
const {execFileSync}=require("node:child_process");
const {chromium}=require("playwright"),{build}=require("esbuild");
(async()=>{
  const base=`https://${process.env.REPLIT_DEV_DOMAIN}`;
  const html=await(await fetch(base)).text();
  const urls=[...html.matchAll(/<link[^>]+href="([^"]+\.css[^"]*)"/g)].map(m=>m[1].replaceAll("&amp;","&"));
  if (!urls.length) urls.push("/src/index.css?direct");
  const css=(await Promise.all(urls.map(async p=>(await fetch(new URL(p,base))).text()))).join("\n");
  const bundle=await build({stdin:{contents:`
    import React,{StrictMode,useRef,useState} from "react";
    import {createRoot} from "react-dom/client";
    import GameHud from "./src/components/GameHud";
    import GameMenu from "./src/components/GameMenu";
    import CameraJoystick from "./src/components/CameraJoystick";
    const engine={state:{cash:81,tweak:76,stars:2,meth:0,product:0,narcan:0},
      capacity:20,carried:5,district:"fixture",navigation:{active:false},activeMission:null};
    window.mapCalls=0;window.axes={x:0,y:0};
    function App(){
      const miniRef=useRef(null),[zoom,setZoom]=useState(1),[heading,setHeading]=useState(-Math.PI/2);
      const [status,setStatus]=useState("saved"),[open,setOpen]=useState(false);
      window.setHeading=setHeading;window.setSave=setStatus;
      return <div className="fixed inset-0 overflow-hidden">
        <GameHud engine={engine} playerName="Fixture player" saveStatus={status} offline={false}
          loggingOut={false} miniRef={miniRef} mapOpen={false} onMapOpen={()=>window.mapCalls++}
          miniZoom={zoom} onMiniZoom={setZoom} viewHeading={heading} onInventory={()=>{}}
          seasonText="Fixture season" wipeText="fixture" online={0} onLogout={()=>{}}/>
        <CameraJoystick disabled={open} onChange={v=>window.axes=v}/>
        <GameMenu open={open} onOpenChange={setOpen} items={[{id:"help",label:"Help",onSelect:()=>{window.selected=true;}}]}/>
      </div>;
    }
    createRoot(document.getElementById("root")).render(<StrictMode><App/></StrictMode>);
  `,resolveDir:process.cwd(),loader:"tsx"},bundle:true,write:false,jsx:"automatic",format:"iife",
    define:{"process.env.NODE_ENV":'"development"'}});
  const browser=await chromium.launch({executablePath:execFileSync("which",["chromium"],{encoding:"utf8"}).trim(),
    args:["--no-sandbox","--disable-dev-shm-usage"]});
  try{
    fs.mkdirSync("generated-artifacts/reference-hud",{recursive:true});
    for(const viewport of [{width:390,height:844},{width:844,height:390}]){
      const page=await browser.newPage({viewport,hasTouch:true}),errors=[];
      page.on("pageerror",e=>errors.push(e.message));
      await page.setContent('<style>body{margin:0;background:#15232d;color:white}</style><div id="root"></div>');
      await page.addStyleTag({content:css});await page.addScriptTag({content:bundle.outputFiles[0].text});
      const map=page.getByRole("button",{name:"Enlarge city map"});
      const cash=page.getByTestId("cash-hud"),compass=page.getByLabel("Compass",{exact:true});
      const zoomIn=page.getByRole("button",{name:"Zoom in minimap"}),zoomOut=page.getByRole("button",{name:"Zoom out minimap"});
      const mb=await map.boundingBox(),cb=await cash.boundingBox(),nb=await compass.boundingBox(),zb=await zoomOut.boundingBox();
      assert.equal(await zoomIn.evaluate(b=>getComputedStyle(b).borderRadius),"50%");
      assert.equal(await zoomOut.evaluate(b=>getComputedStyle(b).borderRadius),"50%");
      assert(mb.x>viewport.width/2 && mb.y<24 && Math.abs(mb.width-mb.height)<1);
      assert.notEqual(await map.locator("canvas").evaluate(c=>getComputedStyle(c).borderRadius),"0px");
      assert(cb.x>=0 && cb.x+cb.width<=mb.x-7,"money stays fully visible to the left of the map");
      assert(cb.y>=mb.y && cb.y<mb.y+mb.height,"money sits beside rather than below the map");
      assert(Math.abs(nb.x+nb.width/2-viewport.width/2)<1 && nb.y<24);
      await cash.getByText("$81",{exact:true}).waitFor();
      await cash.getByText("ENERGY: 76 / 100",{exact:true}).waitFor();
      assert.equal(await cash.evaluate(c=>getComputedStyle(c).backgroundColor),"rgba(0, 0, 0, 0)");
      assert.equal(await page.getByText("Follow player",{exact:true}).count(),0);
      const rotation=()=>compass.locator("svg").evaluate(s=>parseFloat(s.style.transform.slice(7)));
      assert.equal(await rotation(),0);
      for(const [heading,degrees] of [[0,-90],[Math.PI/2,-180],[Math.PI,-270]]){
        await page.evaluate(h=>window.setHeading(h),heading);
        await page.waitForFunction(d=>parseFloat(document.querySelector('[aria-label="Compass"] svg').style.transform.slice(7))===d,degrees);
      }
      assert(await zoomOut.isDisabled());
      for(let i=0;i<3;i++) await zoomIn.tap();
      assert(await zoomIn.isDisabled());
      for(let i=0;i<3;i++) await zoomOut.tap();
      assert(await zoomOut.isDisabled());
      await map.tap();assert.equal(await page.evaluate(()=>window.mapCalls),1);
      assert.equal(await page.getByTestId("camera-stick-visual").count(),0,"map/zoom touches never start camera");
      assert.equal(await page.getByText("Player status",{exact:true}).count(),0);
      assert.equal(await page.getByText("Fixture player",{exact:true}).count(),0);
      assert.equal(await page.locator("details").count(),0,"no expandable black status box remains");
      await page.evaluate(()=>window.setSave("conflict"));
      await page.getByTestId("save-status").getByText("Not saving · reload latest save",{exact:true}).waitFor();
      await page.evaluate(()=>window.setSave("saved"));
      const menu=page.getByRole("button",{name:"Menu",exact:true});
      const menuBox=await menu.boundingBox();
      assert(menuBox.x>=mb.x+mb.width-1,"menu beside map");
      await menu.tap();await page.getByRole("dialog",{name:"Game menu"}).waitFor();
      await page.getByRole("button",{name:"Help",exact:true}).click();
      assert(await page.evaluate(()=>window.selected));
      await page.getByRole("dialog",{name:"Game menu"}).waitFor({state:"hidden"});
      assert.equal(await page.getByTestId("camera-stick-visual").count(),0);
      await page.screenshot({path:`generated-artifacts/reference-hud/${viewport.width}.jpg`});
      assert.deepEqual(errors,[]);await page.close();
    }
    console.log("PASS real HUD components: round upper-right map, money/numeric energy/save status beside map, centered compass at every cardinal heading, zoom limits, map/menu/status interactions and no camera interference in portrait/landscape.");
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
