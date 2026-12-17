"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { Engine } from "@/lib/game/engine";
import { DISTRICTS, BLOCK_PX, WORLD_PX, districtOfBlock, type DistrictId } from "@/lib/game/world";

const ZOOM_LEVELS = [1, 2, 3, 4, 6, 8];
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export default function CityMap({ engine, onClose, onHome, onProperties }: {
  engine: Engine;
  onClose: () => void;
  onHome: () => void;
  onProperties: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const [zoom, setZoom] = useState(2);
  // Panning is canvas-only state. A pointer event must not trigger a React
  // commit, redraw effect and replay of that same continuous pointer event.
  const center = useRef({ x: engine.x, y: engine.y });
  const redraw = useRef<(() => void) | null>(null);
  const [, refresh] = useState(0);

  const recenter = () => {
    if (zoom === 1) setZoom(2);
    center.current = { x: engine.x, y: engine.y };
    redraw.current?.();
  };
  const setZoomAroundCenter = (nextZoom: number) => {
    setZoom(clamp(nextZoom, 1, 8));
    if (nextZoom <= 1) center.current = { x: engine.x, y: engine.y };
  };
  const zoomStep = (direction: -1 | 1) => {
    const currentIndex = ZOOM_LEVELS.findIndex((level) => level >= zoom);
    const index = currentIndex < 0 ? ZOOM_LEVELS.length - 1 : currentIndex;
    setZoomAroundCenter(ZOOM_LEVELS[clamp(index + direction, 0, ZOOM_LEVELS.length - 1)]);
  };
  const resetView = () => {
    setZoom(1);
    center.current = { x: engine.x, y: engine.y };
    redraw.current?.();
  };

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    engine.keys.clear();
    engine.input = { x: 0, y: 0 };
    close.current?.focus();
    const keyboard = (event: KeyboardEvent) => {
      if (event.type === "keydown" && event.key === "Escape") { event.preventDefault(); onClose(); }
      if (event.type === "keydown" && event.key === "Tab") {
        const buttons = dialog.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
        if (buttons?.length) {
          const first = buttons[0], last = buttons[buttons.length - 1];
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
        }
      }
      event.stopPropagation();
    };
    document.addEventListener("keydown", keyboard);
    document.addEventListener("keyup", keyboard);
    return () => {
      document.removeEventListener("keydown", keyboard);
      document.removeEventListener("keyup", keyboard);
      engine.keys.clear();
      previous?.focus();
    };
  }, [engine, onClose]);

  useEffect(() => {
    const draw = () => {
      const ctx = canvas.current?.getContext("2d");
      if (!ctx) return;
      const size = canvas.current!.width;
      // Engine owns all world layers (including the live route); the extended
      // renderer accepts zoom and a world-space center for a cropped view.
      engine.renderMinimap(ctx, size, zoom, center.current);
      const halfView = WORLD_PX / (2 * zoom);
      const viewCenter = {
        x: clamp(center.current.x, halfView, WORLD_PX - halfView),
        y: clamp(center.current.y, halfView, WORLD_PX - halfView),
      };

      const point = (x: number, y: number) => zoom <= 1
        ? { x: x / WORLD_PX * size, y: y / WORLD_PX * size }
        : { x: (x - viewCenter.x) / WORLD_PX * size * zoom + size / 2, y: (y - viewCenter.y) / WORLD_PX * size * zoom + size / 2 };
      if (zoom <= 1) {
        const centers = new Map<DistrictId, { x: number; y: number; n: number }>();
        for (let y = 0; y < 13; y++) for (let x = 0; x < 13; x++) {
          const id = districtOfBlock(x, y), p = centers.get(id) ?? { x: 0, y: 0, n: 0 };
          p.x += (x + 0.5) * BLOCK_PX;
          p.y += (y + 0.5) * BLOCK_PX;
          p.n++;
          centers.set(id, p);
        }
        ctx.save();
        ctx.font = "bold 16px system-ui";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        for (const [id, p] of centers) {
          const at = point(p.x / p.n, p.y / p.n);
          const label = DISTRICTS[id].name.toUpperCase();
          const width = ctx.measureText(label).width + 14;
          ctx.fillStyle = "rgba(9,9,11,.78)";
          ctx.fillRect(at.x - width / 2, at.y - 13, width, 26);
          ctx.fillStyle = "#fafafa";
          ctx.fillText(label, at.x, at.y);
        }
        ctx.restore();
      }

      // The engine draws the map's canonical markers. Repaint remote players
      // above it so friend and non-friend colors stay distinct from pawn shops.
      for (const player of engine.others.values()) {
        const at = point(player.x, player.y);
        if (at.x < -8 || at.y < -8 || at.x > size + 8 || at.y > size + 8) continue;
        ctx.beginPath();
        ctx.arc(at.x, at.y, 4, 0, Math.PI * 2);
        ctx.fillStyle = player.friend ? "#22c55e" : "#f472b6";
        ctx.fill();
        ctx.strokeStyle = "rgba(9,9,11,.9)";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      const player = point(engine.x, engine.y);
      ctx.save();
      ctx.translate(player.x, player.y);
      ctx.rotate(engine.angle + Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.lineTo(7, 7);
      ctx.lineTo(0, 4);
      ctx.lineTo(-7, 7);
      ctx.closePath();
      ctx.fillStyle = "#fff";
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 2;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };
    redraw.current = draw;
    draw();
    const timer = window.setInterval(() => {
      draw();
      refresh((value) => value + 1);
    }, 300);
    return () => {
      clearInterval(timer);
      redraw.current = null;
    };
  }, [engine, zoom]);

  const nav = engine.navigation;
  const beginPan = (event: PointerEvent<HTMLCanvasElement>) => {
    if (zoom <= 1) return;
    drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const movePan = (event: PointerEvent<HTMLCanvasElement>) => {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const scale = WORLD_PX / (rect.width * zoom);
    const dx = event.clientX - active.x;
    const dy = event.clientY - active.y;
    if ((!dx && !dy) || rect.width <= 0) return;
    active.x = event.clientX;
    active.y = event.clientY;
    const halfView = WORLD_PX / (2 * zoom);
    const next = {
      x: clamp(center.current.x - dx * scale, halfView, WORLD_PX - halfView),
      y: clamp(center.current.y - dy * scale, halfView, WORLD_PX - halfView),
    };
    if (next.x === center.current.x && next.y === center.current.y) return;
    center.current = next;
    redraw.current?.();
  };
  const endPan = (event: PointerEvent<HTMLCanvasElement>) => {
    if (drag.current?.pointerId === event.pointerId) drag.current = null;
  };

  return (
    <div className="absolute inset-0 z-[45] flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
      onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="city-map-title"
        className="max-h-[95dvh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-white/15 bg-zinc-950 p-3 text-white shadow-2xl sm:p-5">
        <header className="mb-3 flex items-center justify-between gap-3">
          <div>
            <h2 id="city-map-title" className="text-lg font-black tracking-wide">CITY MAP</h2>
            <p className="text-xs text-zinc-400">Live positions · north is up</p>
          </div>
          <button ref={close} onClick={onClose} aria-label="Close city map"
            className="min-h-11 rounded-lg bg-white/10 px-4 text-sm font-bold focus-visible:outline-2 focus-visible:outline-cyan-300">Close</button>
        </header>
        <div className="city-map-body">
          <div className="city-map-main min-w-0">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2" role="group" aria-label="Map zoom controls">
              <button onClick={() => zoomStep(-1)} disabled={zoom <= 1} aria-label="Zoom out"
                className="min-h-11 min-w-11 rounded-lg border border-white/15 bg-white/10 text-xl font-bold disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-cyan-300">−</button>
              <span aria-live="polite" className="min-w-12 text-center font-mono text-sm tabular-nums">{zoom}×</span>
              <button onClick={() => zoomStep(1)} disabled={zoom >= 8} aria-label="Zoom in"
                className="min-h-11 min-w-11 rounded-lg border border-white/15 bg-white/10 text-xl font-bold disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-cyan-300">+</button>
              <button onClick={resetView} aria-label="Reset map to full view at 1x"
                className="min-h-11 rounded-lg border border-white/15 px-3 text-xs font-bold focus-visible:outline-2 focus-visible:outline-cyan-300">Reset</button>
            </div>
            <button onClick={recenter} aria-label="Center map on your location"
              className="min-h-11 rounded-lg bg-cyan-300 px-3 text-xs font-black text-zinc-950 focus-visible:outline-2 focus-visible:outline-white">Center on me</button>
          </div>
          <div className="city-map-image flex h-[min(44dvh,calc(100vw-3.5rem),640px)] justify-center overflow-hidden rounded-xl border border-white/10 bg-zinc-900">
            <canvas ref={canvas} width={768} height={768} role="img"
              aria-label={`City map at ${zoom} times zoom. Drag to pan when zoomed. Shows your location, home, other players, shops and the active home route.`}
              onPointerDown={beginPan} onPointerMove={movePan} onPointerUp={endPan} onPointerCancel={endPan}
              onLostPointerCapture={endPan}
              className={`block aspect-square h-full max-w-full object-contain ${zoom > 1 ? "cursor-grab active:cursor-grabbing" : ""}`}
              style={{ touchAction: "none" }} />
          </div>
          </div>
          <div className="city-map-details">
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-zinc-300">
              {[
                ["bg-white", "You"], ["bg-yellow-300", "Home / your properties"],
                ["bg-cyan-300", "Home route"], ["bg-green-500", "Friends"],
                ["bg-pink-400", "Players"], ["bg-orange-400", "Pawn shops"], ["bg-red-400", "Gun shops"], ["bg-teal-300", "Mechanic shops"], ["bg-purple-400", "Dealers"],
                ["bg-lime-400", "Groceries (zoom in)"], ["bg-teal-400", "Clothes (zoom in)"],
              ].map(([color, label]) => <span key={label} className="flex items-center gap-1.5">
                <span className={`inline-block h-2 w-2 rounded-full ${color}`} />{label}
              </span>)}
            </div>
            <div className="mt-3 rounded-xl bg-white/5 p-3">
              <p className="text-sm font-bold">{nav.active ? `Route: ${nav.label}` : nav.arrived ? `Reached: ${nav.label}` : "Your home: Casper’s Hot Dogs"}</p>
              <p className="mt-1 text-xs text-zinc-400">
                {nav.active && nav.route
                  ? `${Math.round(nav.route.distance)} world units remaining · shortest clear street route`
                  : nav.active ? "No clear route from this position. Move into an open area to recalculate."
                  : nav.arrived ? nav.label === "Home" ? "You reached Casper’s Hot Dogs."
                  : `You reached ${nav.label}. Follow the mission instruction to finish the job.`
                  : "Your starting home and storage are at Casper’s. Tap Route home for directions."}
              </p>
              <p className="mt-1 text-[11px] text-zinc-500">Updates as you move. Cyan GO marks your mission destination. For chop jobs, drive close to the shop.</p>
            </div>
            <div className="mt-3 flex flex-wrap gap-2 text-sm font-bold">
              <button onClick={onHome} className="min-h-11 flex-1 rounded-xl bg-cyan-300 px-4 text-zinc-950">Route home</button>
              {nav.active && <button onClick={() => { nav.cancel(); refresh((value) => value + 1); }}
                className="min-h-11 rounded-xl border border-white/15 px-4">Clear route</button>}
              <button onClick={onProperties} className="min-h-11 rounded-xl bg-white/10 px-4">My properties</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
