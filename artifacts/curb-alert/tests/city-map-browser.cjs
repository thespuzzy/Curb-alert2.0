// Isolate the real map component from software-WebGL timing and player saves.
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { chromium } = require("playwright");
const { build } = require("esbuild");

(async () => {
  const bundle = await build({
    stdin: { contents: `
      import React, { StrictMode, Profiler, useState, useEffect } from "react";
      import { createRoot } from "react-dom/client";
      import CityMap from "./src/components/CityMap";
      window.metrics = { commits: 0, draws: 0, center: null };
      const engine = {
        x: 2200, y: 2400, angle: 0, keys: new Set(), input: {x:0,y:0},
        others: new Map(), navigation: { active: false, arrived: false, label: "Home", cancel() { this.active = false; } },
        renderMinimap(ctx, size, zoom, center) {
          window.metrics.draws++;
          window.metrics.center = {...center};
          ctx.fillStyle = "#18332f"; ctx.fillRect(0,0,size,size);
        }
      };
      function App() {
        const [open, setOpen] = useState(true);
        const [, tick] = useState(0);
        useEffect(() => { const timer = setInterval(() => tick(n => n + 1), 150); return () => clearInterval(timer); }, []);
        return <Profiler id="map" onRender={() => window.metrics.commits++}>
          {open ? <CityMap engine={engine} onClose={() => setOpen(false)}
            onHome={() => { engine.navigation.active = true; engine.navigation.route = {distance: 100}; }}
            onProperties={() => setOpen(false)} /> : <button onClick={() => setOpen(true)}>Open map</button>}
        </Profiler>;
      }
      createRoot(document.getElementById("root")).render(<StrictMode><App /></StrictMode>);
    `, resolveDir: process.cwd(), loader: "tsx" },
    bundle: true, write: false, format: "iife", jsx: "automatic",
    define: { "process.env.NODE_ENV": '"development"' },
  });
  const browser = await chromium.launch({
    executablePath: execFileSync("which", ["chromium"], { encoding: "utf8" }).trim(),
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  try {
    for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
      const page = await browser.newPage({ viewport, hasTouch: true });
      const errors = [];
      page.on("pageerror", e => errors.push(e.message));
      page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
      await page.setContent(`<div id="root"></div><style>
        body { margin:0; background:#111; color:white; font-family:sans-serif; }
        [role=dialog] { max-height:95vh; overflow:auto; padding:12px; }
        canvas { display:block; width:300px; height:300px; touch-action:none; }
        button { min-height:44px; margin:2px; }
      </style>`);
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      const map = page.getByRole("img", { name: /City map at/ });
      await map.waitFor();
      await page.getByRole("button", { name: "Zoom in", exact: true }).click();
      const before = await page.evaluate(() => ({...window.metrics, center:{...window.metrics.center}}));
      const box = await map.boundingBox();
      const cdp = await page.context().newCDPSession(page);
      const start = { x: box.x + 140, y: box.y + 100 };
      await map.evaluate(el => el.addEventListener("pointerdown", event => {
        window.mapPointer = event.pointerId;
      }));
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ ...start, id: 1 }] });
      for (let i = 1; i <= 24; i++) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove",
          touchPoints: [{ x: start.x + i * 2, y: start.y + i, id: 1 }] });
      }
      // Stationary captured events previously still created new center objects.
      await map.evaluate(el => {
        const rect = el.getBoundingClientRect();
        for (let i = 0; i < 100; i++) el.dispatchEvent(new PointerEvent("pointermove", {
          pointerId: window.mapPointer, clientX: rect.x + 188, clientY: rect.y + 124, bubbles: true,
        }));
        el.dispatchEvent(new PointerEvent("pointercancel", { pointerId: window.mapPointer, bubbles: true }));
      });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await page.waitForTimeout(650);
      const after = await page.evaluate(() => window.metrics);
      assert.notDeepEqual(after.center, before.center, "touch panning moves map");
      assert(after.commits - before.commits < 50, "panning cannot cause an unbounded React update loop");
      assert(after.draws - before.draws < 80, "stationary events cannot cause a redraw loop");
      await page.getByRole("button", { name: "Center map on your location" }).click();
      assert.deepEqual(await page.evaluate(() => window.metrics.center), { x: 2200, y: 2400 });
      await page.getByRole("button", { name: "Reset map to full view at 1x" }).click();
      await page.getByRole("img", { name: /City map at 1 times/ }).waitFor();
      await page.getByRole("button", { name: "Route home", exact: true }).click();
      await page.getByRole("button", { name: "Clear route", exact: true }).click();
      await page.getByRole("button", { name: "Close city map" }).click();
      await page.getByRole("button", { name: "Open map" }).click();
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Open map" }).waitFor();
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log("PASS real CityMap in React StrictMode: touch drag, stationary events, bounded updates, zoom, recenter, routes, close/reopen, portrait and landscape.");
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
