const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), ts = require("typescript");
require.extensions[".ts"] = (module, filename) => module._compile(ts.transpileModule(
  fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020 } }).outputText, filename);
const { GameAudio, sanitizeAudio, DEFAULT_AUDIO } = require("../src/lib/game/audio.ts");

class Param {
  value = 0;
  setValueAtTime(v) { this.value = v; }
  setTargetAtTime(v) { this.value = v; }
  linearRampToValueAtTime(v) { this.value = v; }
  exponentialRampToValueAtTime(v) { this.value = v; }
}
class Node {
  gain = new Param();
  frequency = new Param();
  connect(to) { this.to = to; }
  disconnect() {}
  start() { this.started = true; }
  stop(at) {
    if (typeof at === "number") { this.stopAt = at; return; }
    this.stopped = true;
    this.onended?.();
  }
}
class Context {
  currentTime = 1;
  state = "suspended";
  destination = {};
  oscillators = [];
  createGain() { return new Node(); }
  createDynamicsCompressor() { return new Node(); }
  createOscillator() { const n = new Node(); this.oscillators.push(n); return n; }
  async resume() { this.state = "running"; }
  async suspend() { this.state = "suspended"; }
  async close() { this.state = "closed"; }
}
const frame = {x:0,y:0,vehicle:null,speed:0,siren:0,alarm:false,health:100,swing:0,paused:false};
async function fixture(fn) {
  global.window = { AudioContext: Context };
  const a = new GameAudio();
  try { await a.unlock(); await fn(a, a.ctx); }
  finally { a.dispose(); delete global.window; }
}
test("audio preferences clamp corrupt values without changing defaults", () => {
  assert.deepEqual(sanitizeAudio(null), DEFAULT_AUDIO);
  assert.deepEqual(sanitizeAudio({muted:true,effects:101,music:-2}), {muted:true,effects:100,music:0});
  assert.deepEqual(sanitizeAudio({muted:"yes",effects:NaN,music:"90"}), DEFAULT_AUDIO);
});
test("no context or autoplay before unlock; repeated unlock uses one context", async () => {
  const a = new GameAudio();
  a.setMenu(true); a.play("click"); a.update(frame);
  assert.equal(a.ctx, null);
  a.dispose();
  await fixture(async (a, ctx) => {
    await a.unlock();
    assert.equal(a.ctx, ctx);
    assert.equal(ctx.oscillators.length, 2, "only two reusable gameplay loops");
  });
});
test("automatic startup enables menu audio without a gesture and preserves mute", async () => {
  global.window = {AudioContext:Context};
  const a=new GameAudio();
  try {
    a.configure({muted:true,effects:65,music:30});
    a.startAutomatically();
    assert.equal(a.ctx,null,"saved mute prevents automatic startup");
    a.configure({muted:false,effects:0,music:0});
    a.startAutomatically();
    assert.equal(a.ctx,null,"silent mix stays silent");
    a.configure(DEFAULT_AUDIO);
    a.setMenu(true);
    a.startAutomatically();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(a.ctx.state,"running");
    assert(a.musicVoices.size>0,"menu music starts automatically");
    const ctx=a.ctx;
    a.setHidden(true);
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(ctx.state,"suspended");
    a.setHidden(false);
    a.startAutomatically();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(ctx.state,"running","automatically resumes after returning");
    assert.equal(a.ctx,ctx,"reuses the same context");
  } finally {a.dispose();delete global.window;}
});
test("music exists only in menus and stops all scheduled notes on exit", async () => {
  await fixture((a, ctx) => {
    a.setMenu(true);
    assert(a.musicVoices.size > 0);
    const music = [...a.musicVoices];
    a.setMenu(false);
    assert(music.every(v => v.stopped));
    assert.equal(a.musicVoices.size, 0);
    const count = ctx.oscillators.length;
    a.scheduleMusic();
    assert.equal(ctx.oscillators.length, count);
  });
});
test("mute and zero sliders silence audio independently", async () => {
  await fixture((a, ctx) => {
    a.setMenu(true);
    a.configure({muted:false,effects:0,music:30});
    assert.equal(a.effects.gain.value, 0);
    assert(a.musicVoices.size > 0);
    const count = ctx.oscillators.length;
    a.play("boom");
    assert.equal(ctx.oscillators.length, count);
    a.configure({muted:false,effects:65,music:0});
    assert.equal(a.musicVoices.size, 0);
    a.setMenu(false); a.play("click");
    assert(ctx.oscillators.length > count);
    a.configure({muted:true,effects:65,music:30});
    assert.equal(a.master.gain.value, 0);
    assert.equal(a.engine.gain.gain.value, 0);
  });
});
test("engine responds to speed, bicycle stays quiet, menus and pause suppress movement", async () => {
  await fixture((a) => {
    a.update({...frame,vehicle:"car",speed:0});
    const idle = a.engine.oscillator.frequency.value;
    a.update({...frame,vehicle:"car",speed:400,siren:0.6});
    assert(a.engine.oscillator.frequency.value > idle);
    assert(a.engine.gain.gain.value > 0);
    assert(a.siren.gain.gain.value > 0);
    a.update({...frame,vehicle:"bicycle",speed:100});
    assert.equal(a.engine.gain.gain.value, 0);
    a.update({...frame,vehicle:"car",paused:true,siren:1});
    assert.equal(a.engine.gain.gain.value, 0);
    assert.equal(a.siren.gain.gain.value, 0);
    a.setMenu(true); a.update({...frame,vehicle:"car"});
    assert.equal(a.engine.gain.gain.value, 0);
  });
});
test("footsteps follow distance, teleports do not step, damage and swings get cues", async () => {
  await fixture((a,ctx) => {
    const cues = []; a.play = e => cues.push(e);
    a.update(frame); a.update({...frame,x:12}); a.update({...frame,x:25});
    assert.deepEqual(cues, ["step"]);
    a.update({...frame,x:900});
    assert.equal(cues.length, 1);
    a.update({...frame,x:900,health:95,swing:1});
    assert.deepEqual(cues, ["step","hit","rustle"]);
    a.update({...frame,x:901,paused:true});
    assert.equal(cues.length, 3);
  });
});
test("background suspends audio, return requires gesture, disposal closes resources", async () => {
  await fixture(async (a,ctx) => {
    a.setMenu(true); a.update({...frame,vehicle:"car"});
    a.setHidden(true);
    assert.equal(ctx.state, "suspended");
    assert.equal(a.master.gain.value, 0);
    assert.equal(a.musicVoices.size, 0);
    a.setHidden(false);
    assert.equal(ctx.state, "suspended");
    await a.unlock();
    assert.equal(ctx.state, "running");
    a.dispose();
    assert.equal(ctx.state, "closed");
    assert(ctx.oscillators.every(n => n.stopped));
    assert.equal(a.voices.size, 0);
  });
});
test("presentation audio does not consume deterministic simulation random", () => {
  const source = fs.readFileSync("src/lib/game/audio.ts", "utf8");
  assert(!source.includes("simulation-random"));
});

test("audio reports blocked starts and allows a later release/click gesture to retry", async () => {
  global.window={AudioContext:Context};
  const statuses=[],a=new GameAudio(s=>statuses.push(s));
  try {
    await a.unlock();
    a.ctx.state="suspended";
    a.ctx.resume=async()=>{throw new Error("Gesture required");};
    assert.equal(await a.unlock(),false);
    assert.equal(statuses.at(-1),"blocked");
    a.ctx.resume=async()=>{a.ctx.state="running";};
    assert.equal(await a.unlock(),true);
    assert.equal(statuses.at(-1),"ready");
  } finally {a.dispose();delete global.window;}
});

test("unsupported browsers report failure rather than pretending audio started", async () => {
  global.window={};
  const statuses=[],a=new GameAudio(s=>statuses.push(s));
  try {
    assert.equal(await a.unlock(),false);
    assert.deepEqual(statuses,["unsupported"]);
  } finally {a.dispose();delete global.window;}
});
