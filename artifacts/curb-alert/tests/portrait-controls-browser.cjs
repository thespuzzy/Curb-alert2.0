// Test the real orientation hook and camera control without loading WebGL/saves.
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { build } = require("esbuild");
const { chromium } = require("playwright");
const fs = require("node:fs");

(async () => {
  const css = await (await fetch(`https://${process.env.REPLIT_DEV_DOMAIN}/src/index.css?direct`)).text();
  const bundle = await build({
    stdin: { contents: `
      import React, {useCallback} from "react";
      import {createRoot} from "react-dom/client";
      import {usePortraitControls} from "./src/components/usePortraitControls";
      import CameraJoystick from "./src/components/CameraJoystick";
      import {movementStickAxis, joystickInput} from "./src/lib/game/controls";
      window.axes={x:0,y:0};window.resets=0;
      function App(){
        const clear=useCallback(()=>{window.axes={x:0,y:0};window.resets++},[]);
        const portrait=usePortraitControls(clear);
        window.walkRight=()=>joystickInput(25,0,100,movementStickAxis(false,portrait));
        return <div className="fixed inset-0 bg-zinc-950 text-white">
          <div data-testid="mode">{portrait?"single":"dual"}</div>
          <div data-testid="left-stick">Movement joystick</div>
          {!portrait && <CameraJoystick onChange={value=>window.axes=value}/>}
        </div>;
      }
      createRoot(document.getElementById("root")).render(<App/>);
    `, resolveDir: process.cwd(), loader: "tsx" },
    bundle: true, write: false, jsx: "automatic", format: "iife",
    define: { "process.env.NODE_ENV": '"development"' },
  });
  const browser = await chromium.launch({
    executablePath: execFileSync("which", ["chromium"], { encoding: "utf8" }).trim(),
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.setContent('<div id="root"></div>');
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await page.getByTestId("mode").filter({ hasText: "single" }).waitFor();
    assert.equal(await page.getByTestId("camera-touch-zone").count(), 0);
    assert.equal((await page.evaluate(() => window.walkRight())).x, .5);
    await page.setViewportSize({ width: 844, height: 390 });
    const camera = page.getByTestId("camera-touch-zone");
    await camera.waitFor();
    assert.equal((await page.evaluate(() => window.walkRight())).x, 0);
    const box = await camera.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 45, box.y + box.height / 2);
    assert((await page.evaluate(() => window.axes.x)) > 0);
    await page.setViewportSize({ width: 390, height: 844 });
    await camera.waitFor({ state: "detached" });
    assert.deepEqual(await page.evaluate(() => window.axes), { x: 0, y: 0 });
    assert((await page.evaluate(() => window.resets)) >= 2);
    await page.mouse.up();
    await page.setViewportSize({ width: 844, height: 390 });
    await camera.waitFor();
    assert.deepEqual(await page.evaluate(() => window.axes), { x: 0, y: 0 });
    assert.deepEqual(errors, []);
    fs.mkdirSync("generated-artifacts/portrait-controls", { recursive: true });
    await page.screenshot({ path: "generated-artifacts/portrait-controls/landscape.jpg" });
    console.log("PASS: portrait single stick, landscape dual sticks, directional axes and rotation releases held camera input.");
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
