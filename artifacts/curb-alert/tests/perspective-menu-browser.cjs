const assert=require("node:assert/strict"),{randomBytes}=require("node:crypto");
const {execFileSync}=require("node:child_process");
const {chromium}=require("playwright"),{Pool}=require("pg");
if(process.env.REPLIT_DEPLOYMENT==="1")throw new Error("Development fixtures only");
const base=`https://${process.env.REPLIT_DEV_DOMAIN}`;
const pool=new Pool({connectionString:process.env.DATABASE_URL});
let browser,id;
(async()=>{
  const name=`View${randomBytes(4).toString("hex")}`,password=randomBytes(16).toString("hex");
  const response=await fetch(`${base}/api/auth/register`,{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({name,password,look:{}})});
  assert.equal(response.status,200);
  const session=await response.json();id=session.id;
  await require("./complete-tutorial.cjs")(base,session);
  browser=await chromium.launch({
    executablePath:execFileSync("which",["chromium"],{encoding:"utf8"}).trim(),
    args:["--no-sandbox","--disable-dev-shm-usage","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
  const page=await browser.newPage({viewport:{width:844,height:390},hasTouch:true});
  await page.addInitScript(()=>{
    localStorage.setItem("tweaker_quality","low");
    localStorage.setItem("tweaker_tips_v2","1");
  });
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.goto(base);
  await page.getByPlaceholder("Your street name").fill(name);
  await page.locator('input[type="password"]').fill(password);
  await page.locator("form").getByRole("button",{name:"LOG IN",exact:true}).click();
  const menu=page.getByRole("button",{name:"Menu",exact:true});
  await menu.waitFor({timeout:60000});
  await menu.click();
  let camera=page.getByRole("button",{name:/^Camera view/});
  await camera.waitFor();
  assert.match(await camera.innerText(),/Third person/);
  await camera.click();
  await page.waitForFunction(()=>localStorage.getItem("tweaker_perspective")==="first");
  await menu.click();
  camera=page.getByRole("button",{name:/^Camera view/});
  assert.match(await camera.innerText(),/First person/);
  await camera.click();
  await page.waitForFunction(()=>localStorage.getItem("tweaker_perspective")==="third");
  assert.deepEqual(errors,[]);
  console.log("PASS real authenticated Menu camera toggle in both directions and persisted preference");
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{
  await browser?.close();
  if(id)await pool.query("DELETE FROM players WHERE id=$1",[id]);
  await pool.end();
});
