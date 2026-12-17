const assert=require("node:assert/strict");
const {execFileSync}=require("node:child_process");
const {chromium}=require("playwright");
const base=`https://${process.env.REPLIT_DEV_DOMAIN}`;
(async()=>{
  {
    const browser=await chromium.launch({
      executablePath:execFileSync("which",["chromium"],{encoding:"utf8"}).trim(),
      args:["--no-sandbox","--disable-dev-shm-usage",
        "--disable-features=PreloadMediaEngagementData,MediaEngagementBypassAutoplayPolicies",
        "--autoplay-policy=no-user-gesture-required"],
    });
    try{
      const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
      const errors=[];page.on("pageerror",e=>errors.push(e.message));
      await page.addInitScript(()=>{
        window.audioContexts=[];
        const Native=window.AudioContext;
        window.AudioContext=class extends Native{
          constructor(...args){
            super(...args);window.audioContexts.push(this);
          }
          createDynamicsCompressor(){
            const node=super.createDynamicsCompressor();
            this.meter=super.createAnalyser();node.connect(this.meter);return node;
          }
        };
      });
      await page.goto(base);
      await page.waitForFunction(()=>window.audioContexts.length>0);
      await page.waitForFunction(()=>window.audioContexts.at(-1).state==="running");
      await page.waitForFunction(()=>{
        const ctx=window.audioContexts.at(-1),samples=new Float32Array(2048);
        ctx.meter.getFloatTimeDomainData(samples);
        return samples.some(v=>Math.abs(v)>.0001);
      });
      // A saved mute must survive reload, even when the browser allows autoplay.
      await page.evaluate(()=>localStorage.setItem("tweaker_audio",JSON.stringify({muted:true,effects:65,music:30})));
      await page.reload();
      await page.getByPlaceholder("Your street name").waitFor();
      await page.getByRole("button",{name:"Audio",exact:true}).tap();
      await page.getByRole("dialog",{name:"Audio settings",exact:true}).waitFor();
      assert(await page.getByRole("checkbox",{name:"Mute all audio"}).isChecked());
      await page.waitForFunction(()=>{
        const ctx=window.audioContexts.at(-1);
        if(!ctx)return true;
        const samples=new Float32Array(2048);ctx.meter.getFloatTimeDomainData(samples);
        return samples.every(v=>Math.abs(v)<.00001);
      });
      assert.deepEqual(errors,[]);
      console.log("PASS automatic playback without interaction; actual audio output and saved mute");
    }finally{await browser.close();}
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
