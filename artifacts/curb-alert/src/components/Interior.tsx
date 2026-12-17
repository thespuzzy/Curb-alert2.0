"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Engine } from "@/lib/game/engine";
import type { HouseBox } from "@/lib/game/types";
import { ITEMS } from "@/lib/game/types";
import type { Heist, LootSpot } from "@/lib/game/heist";
import InteriorSceneArt from "@/components/InteriorSceneArt";

type ToastFn = (msg: string, kind?: "good" | "bad" | "info") => void;

export default function Interior({ engine, heist, onExit, toast }: { engine: Engine; heist: Heist; onExit: (timedOut: boolean) => void; toast: ToastFn }) {
  const [, setTick] = useState(0);
  const [grab, setGrab] = useState<{ spot: LootSpot; t0: number; need: number } | null>(null);
  const [light, setLight] = useState({ x: 50, y: 60 });
  const [flyouts, setFlyouts] = useState<{ id: number; x: number; y: number; label: string }[]>([]);
  const [shake, setShake] = useState(false);
  const [raidBoxes, setRaidBoxes] = useState<HouseBox[]>([]);
  const [selectedBox, setSelectedBox] = useState<number | null>(null);
  const [raidBusy, setRaidBusy] = useState(false);
  const owner = engine.owned.get(heist.building.id);
  const canRaidBoxes = !!owner && owner.ownerId !== engine.myId;
  const raid = async (action: "inspect" | "take", extra: Record<string, unknown> = {}) => {
    if (raidBusy) return;
    setRaidBusy(true);
    try {
      const result = await engine.saves.raid(action, heist.building.id, extra);
      setRaidBoxes(result.boxes);
      if (action === "inspect") toast(result.boxes.length ? "Boxes found. Move close to search one." : "No player boxes here.", "info");
      else toast("Loot taken from the box.", "good");
    } catch (error) { toast(error instanceof Error ? error.message : "Unable to search boxes.", "bad"); }
    finally { setRaidBusy(false); }
  };
  const exited = useRef(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const move = useRef({ x: 0, y: 0 });
  const keyMove = useRef(new Set<string>());
  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      const k = event.key.toLowerCase();
      if (["w", "a", "s", "d", "arrowup", "arrowleft", "arrowdown", "arrowright"].includes(k)) { event.preventDefault(); keyMove.current.add(k); }
    };
    const up = (event: KeyboardEvent) => keyMove.current.delete(event.key.toLowerCase());
    window.addEventListener("keydown", down); window.addEventListener("keyup", up);
    const timer = setInterval(() => {
      const keys = keyMove.current;
      const x = move.current.x + Number(keys.has("d") || keys.has("arrowright")) - Number(keys.has("a") || keys.has("arrowleft"));
      const y = move.current.y + Number(keys.has("s") || keys.has("arrowdown")) - Number(keys.has("w") || keys.has("arrowup"));
      if (x || y) engine.moveHeist(Math.max(-1, Math.min(1, x)), Math.max(-1, Math.min(1, y)));
    }, 100);
    return () => { clearInterval(timer); window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, [engine]);

  const leave = useCallback(
    (timedOut: boolean) => {
      if (exited.current) return;
      exited.current = true;
      onExit(timedOut);
    },
    [onExit],
  );

  const elapsed = (Date.now() - heist.startedAt) / 1000;
  const remaining = Math.max(0, heist.timeLimit - elapsed);

  useEffect(() => {
    let raf = 0;
    const loop = () => {
      setTick((t) => t + 1);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key.toLowerCase() === "e") leave(false);
    };
    window.addEventListener("keydown", key);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", key);
    };
  }, [leave]);

  useEffect(() => {
    if (remaining <= 0) leave(true);
  }, [remaining, leave]);

  // complete grab
  useEffect(() => {
    if (!grab) return;
    if ((Date.now() - grab.t0) / 1000 >= grab.need) {
      const err = engine.takeLoot(grab.spot);
      if (err) {
        toast(err, "bad");
        setShake(true);
        setTimeout(() => setShake(false), 400);
      } else {
        const l = engine.lootLabel(grab.spot);
        const id = Date.now();
        setFlyouts((f) => [...f, { id, x: grab.spot.x, y: grab.spot.y, label: `+$${l.value.toLocaleString()}` }]);
        setTimeout(() => setFlyouts((f) => f.filter((x) => x.id !== id)), 700);
        navigator.vibrate?.(25);
      }
      setGrab(null);
    }
  });

  const start = (spot: LootSpot) => {
    if (spot.taken || grab) return;
    if (!engine.lootInReach(spot)) { toast("Move closer to search that spot.", "info"); return; }
    setGrab({ spot, t0: Date.now(), need: engine.lootGrabTime(spot) });
  };

  const moveLight = (e: React.PointerEvent) => {
    const r = rootRef.current?.getBoundingClientRect();
    if (!r) return;
    setLight({ x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 });
  };

  const cap = engine.capacity;
  const carried = engine.carried;
  const urgent = remaining < 6;
  const taken = heist.loot.filter((l) => l.taken);
  const haul = taken.reduce((a, l) => a + engine.lootLabel(l).value, 0);

  return (
    <div
      ref={rootRef}
      data-testid="heist-interior"
      onPointerMove={moveLight}
      onPointerDown={moveLight}
      className={`absolute inset-0 z-50 overflow-hidden bg-black ${shake ? "animate-[shake_0.3s]" : ""}`}
      style={{ touchAction: "none" }}
    >
      <style>{`
        @keyframes kenburns { from { transform: scale(1.08) translate(0,0); } to { transform: scale(1.16) translate(-1.5%, -1%); } }
        @keyframes pulseRing { 0%,100% { transform: translate(-50%,-50%) scale(1); opacity: .9 } 50% { transform: translate(-50%,-50%) scale(1.18); opacity: .5 } }
        @keyframes fly { to { left: 50%; top: 104%; transform: translate(-50%,-50%) scale(.3); opacity: 0 } }
        @keyframes shake { 0%,100% { transform: translateX(0) } 25% { transform: translateX(-8px) } 75% { transform: translateX(8px) } }
        @keyframes enter { from { opacity: 0; transform: scale(1.1) } to { opacity: 1; transform: scale(1) } }
      `}</style>
      <div className="absolute inset-0" style={{ animation: "enter .5s ease-out" }}>
        <div className="absolute inset-0" style={{ animation: "kenburns 30s ease-out forwards" }}>
          <InteriorSceneArt scene={heist.scene} />
        </div>
        {/* flashlight darkness */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background: `radial-gradient(circle at ${light.x}% ${light.y}%, rgba(0,0,0,0) 0, rgba(0,0,0,0.05) 110px, rgba(0,0,0,0.62) 300px, rgba(0,0,0,0.8) 600px)`,
          }}
        />
        {heist.alarm && (
          <div
            className="pointer-events-none absolute inset-0"
            style={{ boxShadow: `inset 0 0 160px ${Math.floor(Date.now() / 400) % 2 ? "rgba(239,68,68,0.6)" : "rgba(59,130,246,0.5)"}` }}
          />
        )}

        <div aria-label="Your character" className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-1/2 text-4xl drop-shadow-lg" style={{left: `${heist.playerX ?? 50}%`, top: `${heist.playerY ?? 84}%`}}>🧍</div>
        {raidBoxes.map(box => <button key={`box-${box.id}`} type="button" onPointerDown={event => { event.stopPropagation(); setSelectedBox(box.id); }} className="absolute z-20 -translate-x-1/2 -translate-y-1/2 rounded-lg bg-sky-700/90 p-2 text-2xl shadow-lg" style={{left: `${box.x}%`, top: `${box.y}%`}} aria-label={`Search player box ${box.id + 1}`}>📦</button>)}
        {/* loot hotspots */}
        {heist.loot.map((spot) => {
          const l = engine.lootLabel(spot);
          const grabbing = grab?.spot.id === spot.id;
          const p = grabbing ? Math.min(1, (Date.now() - grab.t0) / 1000 / grab.need) : 0;
          const tooHeavy = l.w > 0 && l.w > cap - carried;
          if (spot.taken) return null;
          return (
            <button
              key={spot.id}
              data-testid={`heist-loot-${spot.id}`}
              onPointerDown={(e) => {
                e.stopPropagation();
                start(spot);
              }}
              className="absolute flex flex-col items-center"
              style={{ left: `${spot.x}%`, top: `${spot.y}%`, transform: "translate(-50%,-50%)" }}
            >
              <span
                className={`absolute left-1/2 top-[26px] h-16 w-16 rounded-full ${tooHeavy ? "bg-red-500/25" : "bg-yellow-300/25"}`}
                style={{ animation: "pulseRing 1.6s ease-in-out infinite" }}
              />
              <span
                className="relative grid h-14 w-14 place-items-center rounded-full text-3xl shadow-[0_0_24px_rgba(253,224,71,0.6)]"
                style={{
                  background: grabbing
                    ? `conic-gradient(#facc15 ${p * 360}deg, rgba(0,0,0,0.6) 0deg)`
                    : tooHeavy
                      ? "rgba(127,29,29,0.7)"
                      : "rgba(0,0,0,0.55)",
                  border: `2px solid ${tooHeavy ? "#f87171" : "#fde047"}`,
                }}
              >
                <span className="grid h-11 w-11 place-items-center rounded-full bg-black/65 font-mono text-xs font-black uppercase tracking-[.16em] text-amber-100">
                  {l.name.slice(0, 2)}
                </span>
              </span>
              <span className="mt-1 whitespace-nowrap rounded-full bg-black/75 px-2 py-0.5 text-[11px] font-bold text-white backdrop-blur">
                {l.name}
                {l.value > 0 && spot.key !== "cash" && <span className="ml-1 text-green-400">${l.value}</span>}
                {l.w > 0 && <span className={`ml-1 ${tooHeavy ? "text-red-400" : "text-zinc-400"}`}>{l.w} kg</span>}
              </span>
            </button>
          );
        })}

        {flyouts.map((f) => (
          <span
            key={f.id}
            className="pointer-events-none absolute text-4xl"
            style={{ left: `${f.x}%`, top: `${f.y}%`, transform: "translate(-50%,-50%)", animation: "fly .7s ease-in forwards" }}
          >
            {f.label}
          </span>
        ))}
      </div>

      {/* top HUD */}
      <div className="safe-top pointer-events-none absolute left-0 right-0 top-0 flex flex-col items-center gap-2 p-3">
        <div className="rounded-full border border-white/15 bg-[#1c2825]/85 px-4 py-1 text-sm font-black text-white backdrop-blur">INSIDE / {heist.title}</div>
        <div
          className={`rounded-2xl px-5 py-2 text-center backdrop-blur ${heist.alarm ? "bg-red-700/80" : urgent ? "bg-orange-600/80" : "bg-black/70"} ${urgent ? "animate-pulse" : ""}`}
        >
          <div className="text-3xl font-black tabular-nums text-white">
            0:{String(Math.ceil(remaining)).padStart(2, "0")}
          </div>
          <div className="text-[11px] font-bold text-white/90">
            {heist.alarm ? "ALARM TRIPPED · COPS EN ROUTE" : "Quiet for now. Keep your head down."}
          </div>
        </div>
        {engine.high && (
          <div className="rounded-full border border-sky-100/20 bg-sky-900/80 px-3 py-0.5 text-[11px] font-black text-sky-50">WIRED · LOOT GRAB 2× FASTER</div>
        )}
      </div>

      {selectedBox !== null && (() => {
        const box = raidBoxes.find(b => b.id === selectedBox);
        if (!box) return null;
        const near = Math.hypot((heist.playerX ?? 50) - box.x, (heist.playerY ?? 84) - box.y) <= 13;
        return <aside className="absolute right-3 top-24 z-30 max-h-[45vh] w-56 overflow-auto rounded-xl bg-zinc-950/95 p-3 text-white shadow-xl">
          <div className="flex justify-between"><h3 className="font-black">📦 Player box {box.id + 1}</h3><button type="button" onClick={() => setSelectedBox(null)}>✕</button></div>
          {!near ? <p className="mt-2 text-xs text-amber-300">Move closer to take loot.</p> : Object.entries(box.items).length === 0 ? <p className="mt-2 text-xs text-zinc-400">Empty box.</p> : Object.entries(box.items).map(([key, amount]) => <button key={key} type="button" disabled={raidBusy} onClick={() => void raid("take", {boxId: box.id, key, quantity: 1})} className="mt-2 w-full rounded-lg bg-amber-400 p-2 text-left text-xs font-bold text-zinc-950 disabled:opacity-50">{ITEMS[key]?.emoji} {ITEMS[key]?.name ?? key} ×{amount} · Take one</button>)}
        </aside>;
      })()}

      {/* bottom HUD */}
      <div className="safe-bottom absolute bottom-0 left-0 right-0 flex items-end justify-between gap-3 p-4">
        <div className="w-56 rounded-2xl bg-black/75 p-3 backdrop-blur">
          <div className="flex justify-between text-xs font-bold text-white">
            <span>HAUL BAG</span>
            <span className={carried > cap * 0.85 ? "text-red-400" : "text-zinc-300"}>
              {carried}/{cap}
            </span>
          </div>
          <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-white/15">
            <div className={`h-full ${carried > cap * 0.85 ? "bg-red-500" : "bg-yellow-300"}`} style={{ width: `${Math.min(100, (carried / cap) * 100)}%` }} />
          </div>
          <div className="mt-1.5 text-[11px] text-zinc-300">
            Haul: <span className="font-bold text-green-400">${haul.toLocaleString()}</span> · {taken.length} grabbed
          </div>
          {canRaidBoxes && <button type="button" disabled={raidBusy} onPointerDown={event => event.stopPropagation()} onClick={() => void raid("inspect")} className="mt-2 min-h-10 w-full rounded-lg bg-sky-300 text-xs font-black text-zinc-950 disabled:opacity-50">{raidBusy ? "Searching…" : "Find player boxes"}</button>}
          <div className="mt-1 text-[10px] text-zinc-500">Move close to an item, then tap it. Use WASD or the arrows below.</div>
          <div className="mt-2 grid grid-cols-3 gap-1 text-center text-white" onPointerLeave={() => { move.current = {x: 0, y: 0}; }}>
            <span /><button type="button" className="rounded bg-white/20 p-2" onPointerDown={() => { move.current.y = -1; }} onPointerUp={() => { move.current.y = 0; }}>▲</button><span />
            <button type="button" className="rounded bg-white/20 p-2" onPointerDown={() => { move.current.x = -1; }} onPointerUp={() => { move.current.x = 0; }}>◀</button>
            <button type="button" className="rounded bg-white/20 p-2" onPointerDown={() => { move.current.y = 1; }} onPointerUp={() => { move.current.y = 0; }}>▼</button>
            <button type="button" className="rounded bg-white/20 p-2" onPointerDown={() => { move.current.x = 1; }} onPointerUp={() => { move.current.x = 0; }}>▶</button>
          </div>
        </div>
        <button
          onPointerDown={(e) => {
            e.stopPropagation();
            leave(false);
          }}
          className="rounded-2xl bg-yellow-300 px-6 py-4 text-lg font-black text-zinc-900 shadow-xl active:scale-95"
        >
          GET OUT
        </button>
      </div>
    </div>
  );
}
