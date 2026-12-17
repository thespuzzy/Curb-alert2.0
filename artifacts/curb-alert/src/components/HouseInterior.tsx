"use client";
import { useCallback, useEffect, useState } from "react";
import type { Engine } from "@/lib/game/engine";
import type { Building } from "@/lib/game/world";
import { HOUSE_BOX_CAPACITY, HOUSE_BOX_LIMIT, ITEMS, weightOf } from "@/lib/game/types";

/** Private owner view. Economic actions are journaled and checked at the property door. */
export default function HouseInterior({ engine, building, onClose, toast }: {
  engine: Engine; building: Building; onClose: () => void; toast: (message: string, kind?: "info" | "good" | "bad") => void;
}) {
  const [position, setPosition] = useState({ x: 50, y: 82 });
  const [selected, setSelected] = useState<number | null>(null);
  const [, refresh] = useState(0);
  const boxes = engine.state.houseBoxes[String(building.id)] ?? [];
  const box = boxes.find(b => b.id === selected);
  const nearBox = box && Math.hypot(box.x - position.x, box.y - position.y) <= 17;
  const move = useCallback((dx: number, dy: number) => setPosition(p => ({
    x: Math.max(5, Math.min(95, p.x + dx * 6)), y: Math.max(10, Math.min(90, p.y + dy * 6)),
  })), []);
  useEffect(() => {
    const wasPaused = engine.paused;
    engine.paused = true; engine.keys.clear(); engine.input = { x: 0, y: 0 };
    const down = (event: KeyboardEvent) => {
      const k = event.key.toLowerCase();
      const d: Record<string, [number, number]> = { w: [0,-1], arrowup: [0,-1], s: [0,1], arrowdown: [0,1], a: [-1,0], arrowleft: [-1,0], d: [1,0], arrowright: [1,0] };
      if (d[k]) { event.preventDefault(); event.stopPropagation(); move(...d[k]); }
      if (k === "escape") { event.preventDefault(); onClose(); }
    };
    window.addEventListener("keydown", down);
    return () => { window.removeEventListener("keydown", down); if (!engine.saves.blocked) engine.paused = wasPaused; };
  }, [engine, move, onClose]);
  const action = (message: string) => { toast(message, "info"); refresh(n => n + 1); };
  const addBox = () => {
    const id = Array.from({length: HOUSE_BOX_LIMIT}, (_, i) => i).find(i => !boxes.some(b => b.id === i));
    if (id === undefined) return;
    action(engine.placeHouseBox(building.id, id, position.x, position.y)); setSelected(id);
  };
  return <section className="absolute inset-0 z-50 flex flex-col bg-zinc-950 p-3 text-white" aria-label={`Inside ${building.name}`}>
    <header className="flex items-center justify-between gap-3 pb-3"><div><p className="text-xs font-bold uppercase tracking-widest text-sky-300">Your property</p><h2 className="text-lg font-black">{building.name}</h2></div><button onClick={onClose} className="min-h-11 rounded-xl bg-white/15 px-4 font-bold">Exit house</button></header>
    <div className="flex min-h-0 flex-1 flex-col gap-3 md:flex-row">
      <div className="relative min-h-72 flex-1 overflow-hidden rounded-2xl border-8 border-stone-600 bg-[repeating-linear-gradient(0deg,#70533b,#70533b_28px,#806049_30px)]" aria-label="House floor">
        <div className="absolute left-3 top-3 rounded bg-black/70 px-2 py-1 text-xs">Move with WASD or the arrows. Select a nearby box.</div>
        <div className="absolute -translate-x-1/2 -translate-y-1/2 text-4xl drop-shadow-lg" style={{left:`${position.x}%`,top:`${position.y}%`}} aria-label="You">🧍</div>
        {boxes.map(b => <button key={b.id} type="button" aria-label={`Box ${b.id + 1}`} onClick={() => setSelected(b.id)} className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-lg p-1 text-4xl ${selected === b.id ? "bg-sky-400/60 ring-2 ring-white" : "bg-black/30"}`} style={{left:`${b.x}%`,top:`${b.y}%`}}>📦</button>)}
        <div className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded bg-black/70 px-3 py-1 text-xs">🚪 Entrance</div>
      </div>
      <aside className="w-full space-y-2 overflow-auto rounded-2xl bg-zinc-900 p-3 md:w-80">
        <div className="grid grid-cols-3 gap-1 text-center"><span /><button className="rounded bg-white/15 p-2" onClick={() => move(0,-1)}>▲</button><span /><button className="rounded bg-white/15 p-2" onClick={() => move(-1,0)}>◀</button><button className="rounded bg-white/15 p-2" onClick={() => move(0,1)}>▼</button><button className="rounded bg-white/15 p-2" onClick={() => move(1,0)}>▶</button></div>
        <button disabled={boxes.length >= HOUSE_BOX_LIMIT} onClick={addBox} className="min-h-11 w-full rounded-xl bg-sky-300 px-3 font-bold text-zinc-950 disabled:bg-zinc-700 disabled:text-zinc-400">Place box here ({boxes.length}/{HOUSE_BOX_LIMIT})</button>
        {box && <button onClick={() => action(engine.placeHouseBox(building.id, box.id, position.x, position.y))} className="min-h-11 w-full rounded-xl bg-white/15 px-3 font-bold">Move selected box here</button>}
        {box ? <div className="space-y-2 rounded-xl bg-black/40 p-3"><h3 className="font-black">Box {box.id + 1} · {weightOf(box.items)}/{HOUSE_BOX_CAPACITY}</h3>
          {!nearBox ? <p className="text-xs text-amber-300">Move closer to access this box.</p> : <>
            <p className="text-xs font-bold text-zinc-400">IN YOUR BAG</p>
            {Object.entries(engine.state.inventory).filter(([k,n]) => n > 0 && Object.hasOwn(ITEMS,k)).map(([key,n]) => <button key={key} onClick={() => action(engine.transferHouseItem(building.id, box.id, key, n, true))} className="block w-full rounded bg-sky-800/60 p-2 text-left text-xs">{ITEMS[key].emoji} {ITEMS[key].name} ×{n} · Store</button>)}
            <p className="text-xs font-bold text-zinc-400">IN THIS BOX</p>
            {Object.entries(box.items).map(([key,n]) => <button key={key} onClick={() => action(engine.transferHouseItem(building.id, box.id, key, n, false))} className="block w-full rounded bg-amber-800/60 p-2 text-left text-xs">{ITEMS[key]?.emoji} {ITEMS[key]?.name ?? key} ×{n} · Take</button>)}
          </>}
        </div> : <p className="text-sm text-zinc-400">Place a box or select one to manage it.</p>}
        <p className="text-xs text-zinc-500">Boxes are separate for each property. Existing shared storage remains at Casper’s. Other players can steal items during a break-in.</p>
      </aside>
    </div>
  </section>;
}
