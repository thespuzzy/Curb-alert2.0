// Real game renderer in an isolated fixture: no auth bypass or save mutations.
const assert=require("node:assert/strict"),fs=require("node:fs");
const {execFileSync}=require("node:child_process");
const {build}=require("esbuild"),{chromium}=require("playwright");
(async()=>{
  const bundle=await build({stdin:{contents:`
    import {Renderer3D} from "./src/lib/game/renderer3d";
    import {Engine} from "./src/lib/game/engine";
    import {defaultState} from "./src/lib/game/types";
    import {getWorld} from "./src/lib/game/world";
    import {WORLD_EYE_HEIGHT} from "./src/lib/game/avatar-scale";
    // Deterministic midday presentation, with no changes to production time.
    Date.now=()=>720000;
    const w=getWorld();
    const engine=new Engine(123,defaultState(),416,4256,{toast(){},modal(){},died(){},busted(){},heist(){}});
    engine.angle=Math.PI/2;
    window.start=quality=>{
      window.r?.dispose();
      const c=document.createElement("canvas");document.querySelector("canvas")?.remove();
      document.body.prepend(c);
      window.r=new Renderer3D(c,document.getElementById("overlay"),document.getElementById("fx"),engine,quality);
      // Software-rendered CI does not measure device FPS. Limit raster size,
      // but retain real geometry, materials, quality-tier effects and shaders.
      window.r.renderer.setPixelRatio(.75);
      window.r.composer?.setPixelRatio(.75);
      window.engine=engine;
      window.draw("third");
    };
    window.draw=view=>{
      const r=window.r;r.setCameraView(view);r.resize(innerWidth,innerHeight);
      r.render(.05);
      return {position:r.camera.position.toArray(),eyeOffset:r.camera.position.y-r.groundAt(engine.x,engine.y),
        expectedEye:WORLD_EYE_HEIGHT,near:r.camera.near,
        health:r.playerHealthAnchor(),avatar:r.player.root.visible,
        samples:r.composer?.renderTarget1.samples,heading:r.movementHeading,
        sky:!!r.sky,drawCalls:r.renderer.info.render.calls,triangles:r.renderer.info.render.triangles,
        binsBatched:r.trashMeshes.can.isInstancedMesh && r.trashMeshes.dump.isInstancedMesh};
    };
  `,resolveDir:process.cwd(),loader:"ts"},bundle:true,write:false,format:"iife",platform:"browser"});
  const browser=await chromium.launch({
    executablePath:execFileSync("which",["chromium"],{encoding:"utf8"}).trim(),
    args:["--no-sandbox","--disable-dev-shm-usage","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
  try{
    fs.mkdirSync("generated-artifacts/perspective",{recursive:true});
    const page=await browser.newPage({viewport:{width:390,height:844}});
    page.setDefaultTimeout(90000);
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.on("console",m=>{if(m.type()==="error"||/shader error|removed|not supported/i.test(m.text()))errors.push(m.text());});
    await page.setContent('<style>body{margin:0;background:black}canvas{display:block;width:100vw;height:100vh}#overlay,#fx{position:fixed;inset:0;pointer-events:none}</style><div id="overlay"></div><div id="fx"></div>');
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    await page.evaluate(()=>window.start("medium"));
    for(const size of [{width:390,height:844},{width:844,height:390}]){
      await page.setViewportSize(size);
      for(const view of ["third","first"]){
        const state=await page.evaluate(v=>window.draw(v),view);
        assert.equal(state.avatar,view==="third");
        assert.equal(state.near,view==="first"?.6:5);
        assert.equal(state.sky,true,"medium includes the shaded sky");
        assert.equal(state.binsBatched,true,"detailed bins stay in two mutable instance batches");
        if(view==="first"){
          assert.equal(state.position[0],416);assert.equal(state.position[2],4256);
          assert(Math.abs(state.eyeOffset-state.expectedEye)<.001,"eye height matches the scaled world avatar, not creator size");
          assert(state.health,"first person health remains visible");
        }
        await page.screenshot({path:`generated-artifacts/perspective/${view}-${size.width}.jpg`});
      }
    }
    for(const model of ["beater","bicycle"]){
      const state=await page.evaluate(model=>{
        const e=window.engine;e.car=e.newCar(model,e.x,e.y,0,"player");
        e.cars.push(e.car);
        const result=window.draw("first");
        result.carVisible=window.r.carRigs.get(e.car.id).root.visible;
        window.draw("third");
        result.restored=window.r.carRigs.get(e.car.id).root.visible;
        // Remove the fixture vehicle before the next scene, rather than
        // leaving a parked car wrapped around the on-foot camera position.
        e.cars=e.cars.filter(car=>car!==e.car);
        e.car=null;
        return result;
      },model);
      assert.equal(state.avatar,false);
      assert.equal(state.carVisible,false,"local vehicle cannot obscure eye view");
      assert.equal(state.restored,true,"vehicle restores when returning to third person");
    }
    await page.evaluate(()=>window.start("high"));
    const high=await page.evaluate(()=>window.draw("first"));
    assert.equal(high.samples,4,"high postprocessing keeps MSAA");
    await page.screenshot({path:"generated-artifacts/perspective/high-first.jpg"});
    await page.evaluate(()=>{Date.now=()=>0;window.draw("first");});
    await page.screenshot({path:"generated-artifacts/perspective/high-first-night.jpg"});
    // Low omits the sky shader and relief maps, but retains detailed base models.
    await page.evaluate(()=>{Date.now=()=>720000;window.start("low");});
    const low=await page.evaluate(()=>window.draw("third"));
    assert.equal(low.sky,false);
    assert.equal(low.samples,undefined);
    await page.screenshot({path:"generated-artifacts/perspective/low-third.jpg"});
    assert.deepEqual(errors,[]);
    console.log("PASS actual WebGL first/third person, portrait/landscape, local avatar/vehicle visibility, health, low/medium/high, day/night, sky, batched art and MSAA; no shader errors");
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
