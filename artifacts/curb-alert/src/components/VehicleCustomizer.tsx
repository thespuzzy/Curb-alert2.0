"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { Engine } from "@/lib/game/engine";
import { CAR_MODELS, type CarModelId } from "@/lib/game/vehicles";
import { CarFactory, type CarRig3D } from "@/lib/game/cars3d";
import {
  ARMOR_STAGES,
  CUSTOM_PAINT_COLORS,
  ENGINE_STAGES,
  PAINT_FINISHES,
  RIM_STYLES,
  SPOILER_STYLES,
  STRIPE_STYLES,
  TINT_STYLES,
  TIRES_STAGES,
  UNDERGLOW_OPTIONS,
  cleanPlate,
  customizationQuote,
  sanitizeVehicleCustom,
  vehicleStatMultipliers,
  type VehicleCustomization,
} from "@/lib/game/vehicle-custom";

type ModTab = "paint" | "body" | "wheels" | "perf";

function CarTurntablePreview({
  model,
  color,
  custom,
  className,
}: {
  model: CarModelId;
  color: string;
  custom: VehicleCustomization;
  className?: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef({ model, color, custom });
  stateRef.current = { model, color, custom };
  const yawRef = useRef(0.55);
  const dragRef = useRef<{ id: number; x: number } | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const canvas = document.createElement("canvas");
    canvas.className = "h-full w-full block touch-none";
    host.appendChild(canvas);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    } catch {
      return () => { canvas.remove(); };
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.85;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(36, 1, 1, 400);
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x18181b, 0.9);
    const key = new THREE.DirectionalLight(0xfff5e6, 2.4);
    key.position.set(55, 80, 65);
    const rim = new THREE.DirectionalLight(0x38bdf8, 1.1);
    rim.position.set(-60, 35, -50);
    scene.add(hemi, key, rim);

    const padGeo = new THREE.CylinderGeometry(36, 38, 1.4, 40);
    const padMat = new THREE.MeshStandardMaterial({ color: "#18181b", roughness: 0.45, metalness: 0.35 });
    const pad = new THREE.Mesh(padGeo, padMat);
    pad.position.y = -0.7;
    const ringGeo = new THREE.RingGeometry(34.5, 35.8, 48);
    const ringMat = new THREE.MeshBasicMaterial({ color: "#22d3ee", side: THREE.DoubleSide, transparent: true, opacity: 0.55 });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.05;
    scene.add(pad, ring);

    const sirenR = new THREE.MeshStandardMaterial({ color: "#ef4444", emissive: "#ef4444", emissiveIntensity: 2 });
    const sirenB = new THREE.MeshStandardMaterial({ color: "#3b82f6", emissive: "#3b82f6", emissiveIntensity: 2 });
    const headMat = new THREE.MeshStandardMaterial({ color: "#fffbe6", emissive: "#fff3c4", emissiveIntensity: 1.5 });
    const factory = new CarFactory("high", sirenR, sirenB, headMat);

    let rig: CarRig3D | null = null;
    let builtModel: CarModelId | null = null;

    const resize = () => {
      const w = Math.max(1, host.clientWidth);
      const h = Math.max(1, host.clientHeight);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const cur = stateRef.current;
      if (!rig || builtModel !== cur.model) {
        if (rig) scene.remove(rig.root);
        rig = factory.create(cur.model, cur.color, false, cur.custom);
        builtModel = cur.model;
        scene.add(rig.root);
      } else {
        factory.applyCustomization(rig, cur.color, cur.custom, false);
      }
      if (!dragRef.current) yawRef.current += dt * 0.55;
      rig.root.rotation.y = yawRef.current;
      const dist = cur.model === "bicycle" ? 54 : 84;
      camera.position.set(0, cur.model === "bicycle" ? 24 : 31, dist);
      camera.lookAt(0, cur.model === "bicycle" ? 10 : 10.5, 0);
      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      factory.dispose();
      padGeo.dispose();
      padMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      sirenR.dispose();
      sirenB.dispose();
      headMat.dispose();
      scene.environment?.dispose();
      renderer.dispose();
      canvas.remove();
    };
  }, []);

  return (
    <div
      ref={hostRef}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        dragRef.current = { id: e.pointerId, x: e.clientX };
      }}
      onPointerMove={(e) => {
        if (!dragRef.current || dragRef.current.id !== e.pointerId) return;
        const dx = e.clientX - dragRef.current.x;
        dragRef.current.x = e.clientX;
        yawRef.current += dx * 0.012;
      }}
      onPointerUp={(e) => {
        if (dragRef.current?.id === e.pointerId) dragRef.current = null;
      }}
      onPointerCancel={() => { dragRef.current = null; }}
      title="Drag horizontally to spin your ride"
      className={`relative cursor-grab touch-none active:cursor-grabbing ${className || "h-44 w-full overflow-hidden rounded-2xl border border-cyan-400/25 bg-[radial-gradient(circle_at_50%_35%,rgba(34,211,238,0.2),rgba(9,9,11,0.95)_72%)]"}`}
    >
      <span className="pointer-events-none absolute bottom-2 right-3 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-bold text-zinc-400">
        ↻ Drag to spin
      </span>
    </div>
  );
}

export default function VehicleCustomizer({
  engine,
  targetId,
  toast,
  sync,
  onClose,
}: {
  engine: Engine;
  /** `"active"` for current/nearby ride, or a garage vehicle ID */
  targetId: string;
  toast: (msg: string, kind?: "good" | "bad" | "info") => void;
  sync: () => Promise<void>;
  onClose?: () => void;
}) {
  // The bay is reachable from the driving HUD, pawn shop and garage. Pause in
  // this shared component so every entry point can acknowledge a stable save.
  useEffect(() => {
    const wasPaused = engine.paused;
    engine.paused = true;
    engine.keys.clear();
    engine.input = { x: 0, y: 0 };
    engine.vehicleControls = null;
    return () => { if (!engine.saves.blocked) engine.paused = wasPaused; };
  }, [engine]);

  const activeCar = targetId === "active" ? engine.nearbyCustomizableCar() : null;
  const storedCar = targetId !== "active" ? engine.state.garage.find((v) => v.id === targetId) ?? null : null;
  const model: CarModelId | null = activeCar?.model ?? storedCar?.model ?? null;
  const initialColor = activeCar?.color ?? storedCar?.color ?? "#dc2626";
  const initialCustom = sanitizeVehicleCustom(activeCar?.custom ?? storedCar?.custom);

  const [tab, setTab] = useState<ModTab>("paint");
  const [color, setColor] = useState(initialColor);
  const [draft, setDraft] = useState<VehicleCustomization>(initialCustom);
  const [busy, setBusy] = useState(false);
  const [, setTick] = useState(0);

  if (!model) {
    return (
      <div className="rounded-xl border border-white/10 bg-black/30 p-4 text-center text-sm text-zinc-400">
        Pull a car or bicycle up to the shop or select one in your Garage to customize it.
      </div>
    );
  }

  const baseSpec = CAR_MODELS[model];
  const isBike = model === "bicycle";
  const currentMaxHp = Math.round(baseSpec.hp * vehicleStatMultipliers(initialCustom).hpMul);
  const currentHp = activeCar ? activeCar.hp : storedCar ? storedCar.hp : currentMaxHp;
  const repairCost = engine.repairCostFor(currentHp, currentMaxHp);
  const quote = customizationQuote(initialColor, initialCustom, color, draft, isBike);

  const curMult = vehicleStatMultipliers(initialCustom);
  const nextMult = vehicleStatMultipliers(draft);

  const statBar = (label: string, baseRatio: number, nextRatio: number) => {
    const curPct = Math.min(100, Math.round(baseRatio * 100));
    const nextPct = Math.min(100, Math.round(nextRatio * 100));
    return (
      <div className="space-y-0.5">
        <div className="flex justify-between text-[10px] font-bold text-zinc-300">
          <span>{label}</span>
          <span className={nextPct > curPct ? "text-emerald-300" : "text-zinc-400"}>
            {nextPct}%{nextPct > curPct ? ` (+${nextPct - curPct}%)` : ""}
          </span>
        </div>
        <div className="relative h-1.5 overflow-hidden rounded-full bg-white/10">
          <div className="absolute inset-y-0 left-0 rounded-full bg-emerald-400/50 transition-all" style={{ width: `${nextPct}%` }} />
          <div className="absolute inset-y-0 left-0 rounded-full bg-cyan-300 transition-all" style={{ width: `${Math.min(curPct, nextPct)}%` }} />
        </div>
      </div>
    );
  };

  const applyMods = async () => {
    setBusy(true);
    const msg = engine.customizeVehicle(targetId, color, draft);
    const bad = !msg.startsWith("🎨");
    toast(msg, bad ? "bad" : "good");
    setTick((x) => x + 1);
    if (!bad) {
      try {
        await sync();
        // A coalesced save may predate this purchase; wait for its own acknowledgement.
        if (engine.saves.hasUnsavedChanges) await sync();
        if (engine.saves.blocked || engine.saves.hasUnsavedChanges) {
          toast("Mods installed locally, but not saved yet. Keep this game open while saving retries.", "bad");
        } else onClose?.();
      } catch {
        toast("Mods are not saved yet. Keep this game open while saving retries.", "bad");
      }
    }
    setBusy(false);
  };

  const handleRepair = async () => {
    setBusy(true);
    const msg = engine.repairVehicle(targetId);
    const bad = !msg.startsWith("🔧");
    toast(msg, bad ? "bad" : "good");
    setTick((x) => x + 1);
    try {
      await sync();
      if (engine.saves.hasUnsavedChanges) await sync();
      if (engine.saves.blocked || engine.saves.hasUnsavedChanges) {
        toast("Repair is not saved yet. Keep this game open while saving retries.", "bad");
      }
    } catch {
      toast("Repair is not saved yet. Keep this game open while saving retries.", "bad");
    }
    setBusy(false);
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-zinc-950 text-white md:flex-row">
      {/* Live 3D preview pane (same layout idea as the character creator) */}
      <div className="relative h-[40%] shrink-0 bg-[radial-gradient(circle_at_50%_35%,rgba(34,211,238,0.22),#09090b_72%)] md:h-full md:w-1/2">
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-between gap-2 p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
          {onClose ? (
            <button type="button" onClick={onClose} className="pointer-events-auto rounded-full bg-black/50 px-3 py-1.5 text-sm font-bold backdrop-blur">
              ← Back
            </button>
          ) : (
            <span />
          )}
          <div className="text-center">
            <div className="text-lg font-black text-cyan-200">🛠️ {baseSpec.name}</div>
            <div className="text-[11px] text-zinc-400">
              Mechanic Bay · Cash <span className="font-bold text-emerald-300">${engine.state.cash.toLocaleString()}</span> · Condition {Math.round((currentHp / Math.max(1, currentMaxHp)) * 100)}%
            </div>
          </div>
          {repairCost > 0 && (
          <button
            type="button"
            disabled={busy || engine.state.cash < repairCost}
            onClick={handleRepair}
            className="min-h-10 shrink-0 rounded-xl bg-emerald-400 px-3 py-1.5 text-xs font-black text-zinc-950 disabled:opacity-40 active:scale-95"
          >
            🔧 Repair ${repairCost}
          </button>
        )}
        </div>
        <div className="absolute inset-0">
          <CarTurntablePreview className="h-full w-full" model={model} color={color} custom={draft} />
        </div>
      </div>

      {/* Controls pane */}
      <div className="flex min-h-0 flex-1 flex-col md:w-1/2">
      {/* Live stat bars */}
      <div className="shrink-0 border-b border-white/10 bg-zinc-900/80 p-2.5">
      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
        {statBar("Top Speed", (baseSpec.maxSpeed * curMult.speedMul) / 620, (baseSpec.maxSpeed * nextMult.speedMul) / 620)}
        {statBar("Acceleration", (baseSpec.accel * curMult.accelMul) / 3.9, (baseSpec.accel * nextMult.accelMul) / 3.9)}
        {statBar("Corner Grip", (baseSpec.grip * curMult.gripMul) / 7.5, (baseSpec.grip * nextMult.gripMul) / 7.5)}
        {statBar("Chassis Armor", (baseSpec.hp * curMult.hpMul) / 300, (baseSpec.hp * nextMult.hpMul) / 300)}
      </div>
      </div>

      {/* Category tabs */}
      <div className="flex shrink-0 gap-1 overflow-x-auto border-b border-white/10 bg-zinc-900/80 p-2">
        {([
          ["paint", "🎨 Paint"],
          ["body", "🏎️ Aero"],
          ["wheels", "🛞 Neon"],
          ["perf", "🔧 Power"],
        ] as [ModTab, string][]).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`min-h-10 shrink-0 rounded-full px-3 py-1.5 text-xs font-black transition ${
              tab === id ? "bg-cyan-300 text-zinc-950 shadow" : "text-zinc-300 hover:bg-white/5"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
      {tab === "paint" && (
        <div className="space-y-3 rounded-xl bg-white/5 p-3">
          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs font-bold text-zinc-300">
              <span>Respray Color</span>
              <span className="text-zinc-400">$80</span>
            </div>
            <div className="grid grid-cols-8 gap-1.5">
              {CUSTOM_PAINT_COLORS.map((swatch) => (
                <button
                  key={swatch.hex}
                  type="button"
                  title={swatch.name}
                  aria-label={swatch.name}
                  onClick={() => setColor(swatch.hex)}
                  style={{ backgroundColor: swatch.hex }}
                  className={`h-8 w-full rounded-lg border-2 transition active:scale-90 ${
                    color.toLowerCase() === swatch.hex.toLowerCase()
                      ? "scale-105 border-yellow-300 ring-2 ring-yellow-300/60"
                      : "border-white/20"
                  }`}
                />
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1.5 text-xs font-bold text-zinc-300">Paint Finish</div>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {PAINT_FINISHES.map((fin) => (
                <button
                  key={fin.id}
                  type="button"
                  onClick={() => setDraft((d) => ({ ...d, finish: fin.id }))}
                  className={`rounded-lg border px-2.5 py-2 text-left text-xs transition ${
                    draft.finish === fin.id
                      ? "border-cyan-300 bg-cyan-400/15 font-black text-white"
                      : "border-white/10 bg-black/30 text-zinc-300"
                  }`}
                >
                  <div>{fin.name}</div>
                  <div className="text-[10px] text-emerald-300">${fin.price}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === "body" && (
        <div className="space-y-3 rounded-xl bg-white/5 p-3">
          {isBike ? (
            <p className="text-xs text-zinc-400">Aero spoilers, vinyl stripes, tints, and plates apply to motor vehicles. Use Paint, Wheels, and Power for bicycles!</p>
          ) : (
            <>
              <div>
                <div className="mb-1.5 text-xs font-bold text-zinc-300">Rear Spoiler / Wing</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {SPOILER_STYLES.map((sp) => (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() => setDraft((d) => ({ ...d, spoiler: sp.id }))}
                      className={`rounded-lg border p-2 text-left text-xs ${
                        draft.spoiler === sp.id ? "border-cyan-300 bg-cyan-400/15" : "border-white/10 bg-black/30"
                      }`}
                    >
                      <div className="flex justify-between font-bold">
                        <span>{sp.name}</span>
                        <span className="text-emerald-300">{sp.price ? `$${sp.price}` : "Stock"}</span>
                      </div>
                      <div className="text-[10px] text-zinc-400">{sp.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-xs font-bold text-zinc-300">Racing Stripes</div>
                <div className="grid grid-cols-4 gap-1.5">
                  {STRIPE_STYLES.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setDraft((d) => ({ ...d, stripe: st.id }))}
                      className={`rounded-lg border p-2 text-center text-xs ${
                        draft.stripe === st.id ? "border-cyan-300 bg-cyan-400/15 font-bold" : "border-white/10 bg-black/30"
                      }`}
                    >
                      <div className="truncate">{st.name}</div>
                      <div className="text-[10px] text-emerald-300">{st.price ? `$${st.price}` : "Off"}</div>
                    </button>
                  ))}
                </div>
                {draft.stripe !== "none" && (
                  <div className="mt-2 flex items-center gap-1.5">
                    <span className="text-[11px] text-zinc-400">Stripe color:</span>
                    {["#f8fafc", "#09090b", "#facc15", "#22d3ee", "#ef4444", "#ec4899"].map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setDraft((d) => ({ ...d, stripeColor: hex }))}
                        style={{ backgroundColor: hex }}
                        className={`h-6 w-6 rounded-full border-2 ${
                          draft.stripeColor.toLowerCase() === hex ? "border-yellow-300 scale-110" : "border-white/30"
                        }`}
                      />
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <div className="mb-1 text-xs font-bold text-zinc-300">Window Tint</div>
                  <div className="space-y-1">
                    {TINT_STYLES.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setDraft((d) => ({ ...d, tint: t.id }))}
                        className={`flex w-full items-center justify-between rounded-lg border px-2 py-1.5 text-xs ${
                          draft.tint === t.id ? "border-cyan-300 bg-cyan-400/15 font-bold" : "border-white/10 bg-black/30"
                        }`}
                      >
                        <span>{t.name}</span>
                        <span className="text-[10px] text-emerald-300">{t.price ? `$${t.price}` : "Stock"}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-bold text-zinc-300" htmlFor="vanity-plate-input">
                    Vanity Plate ($65)
                  </label>
                  <input
                    id="vanity-plate-input"
                    type="text"
                    maxLength={7}
                    value={draft.plate}
                    onChange={(e) => setDraft((d) => ({ ...d, plate: e.target.value.toUpperCase().replace(/[^A-Z0-9 -]/g, "").slice(0, 7) }))}
                    onBlur={() => setDraft((d) => ({ ...d, plate: cleanPlate(d.plate) }))}
                    placeholder="7CURB9"
                    className="w-full rounded-lg border border-yellow-300/40 bg-zinc-950 px-3 py-2 text-center font-mono text-base font-black tracking-widest text-yellow-300 focus:border-yellow-300 focus:outline-none"
                  />
                  <p className="mt-1 text-[10px] text-zinc-400">Up to 7 letters/numbers. Stamped onto your 3D rear plate.</p>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {tab === "wheels" && (
        <div className="space-y-3 rounded-xl bg-white/5 p-3">
          <div>
            <div className="mb-1.5 text-xs font-bold text-zinc-300">Rim & Spoke Finish</div>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {RIM_STYLES.map((rim) => (
                <button
                  key={rim.id}
                  type="button"
                  onClick={() => setDraft((d) => ({ ...d, rims: rim.id }))}
                  className={`rounded-lg border p-2 text-left text-xs ${
                    draft.rims === rim.id ? "border-cyan-300 bg-cyan-400/15 font-bold" : "border-white/10 bg-black/30"
                  }`}
                >
                  <div>{rim.name}</div>
                  <div className="text-[10px] text-emerald-300">{rim.price ? `$${rim.price}` : "Stock"}</div>
                </button>
              ))}
            </div>
            {draft.rims === "neon" && (
              <div className="mt-2 flex items-center gap-1.5">
                <span className="text-[11px] text-zinc-400">Anodized rim glow:</span>
                {UNDERGLOW_OPTIONS.filter((u) => u.value !== "none").map((u) => (
                  <button
                    key={u.value}
                    type="button"
                    onClick={() => setDraft((d) => ({ ...d, rimColor: u.value }))}
                    style={{ backgroundColor: u.value }}
                    className={`h-6 w-6 rounded-full border-2 ${
                      draft.rimColor.toLowerCase() === u.value ? "border-white scale-110" : "border-white/25"
                    }`}
                  />
                ))}
              </div>
            )}
          </div>

          {!isBike && (
            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs font-bold text-zinc-300">
                <span>Street Underglow Neon Kit</span>
                <span className="text-emerald-300">$220</span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {UNDERGLOW_OPTIONS.map((ug) => (
                  <button
                    key={ug.value}
                    type="button"
                    onClick={() => setDraft((d) => ({ ...d, underglow: ug.value }))}
                    className={`flex items-center gap-1.5 rounded-lg border px-2 py-2 text-xs font-bold ${
                      draft.underglow === ug.value ? "border-cyan-300 bg-cyan-400/15" : "border-white/10 bg-black/30"
                    }`}
                  >
                    <span
                      className="h-3.5 w-3.5 shrink-0 rounded-full border border-white/30"
                      style={{ backgroundColor: ug.value === "none" ? "#27272a" : ug.value }}
                    />
                    <span className="truncate text-[11px]">{ug.name.split(" ").at(-1)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "perf" && (
        <div className="space-y-2.5 rounded-xl bg-white/5 p-3">
          {([
            ["Engine & Turbo", "engineStage", ENGINE_STAGES],
            ["Tires & Coilovers", "tiresStage", TIRES_STAGES],
            ["Chassis Armor & Bullbar", "armorStage", ARMOR_STAGES],
          ] as const).map(([label, field, stages]) => (
            <div key={field}>
              <div className="mb-1 text-xs font-bold text-zinc-300">{label}</div>
              <div className="grid grid-cols-3 gap-1.5">
                {stages.map((st) => {
                  const selected = draft[field] === st.stage;
                  const owned = initialCustom[field] >= st.stage;
                  return (
                    <button
                      key={st.stage}
                      type="button"
                      disabled={st.stage < initialCustom[field]}
                      onClick={() => setDraft((d) => ({ ...d, [field]: st.stage }))}
                      className={`rounded-lg border p-2 text-left text-xs disabled:opacity-40 ${
                        selected ? "border-cyan-300 bg-cyan-400/15" : "border-white/10 bg-black/30"
                      }`}
                    >
                      <div className="font-bold leading-tight">{st.name}</div>
                      <div className="mt-0.5 text-[10px] text-zinc-400 leading-snug">{st.desc}</div>
                      <div className="mt-1 text-[10px] font-black text-emerald-300">
                        {owned ? "INSTALLED" : `$${Math.round((st.price - stages[initialCustom[field]].price) * (isBike ? 0.35 : 1))}`}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      </div>

      <div className="shrink-0 border-t border-white/10 bg-zinc-900/90 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={busy || engine.state.cash < quote}
          onClick={applyMods}
          className="min-h-12 flex-1 rounded-xl bg-yellow-300 px-4 py-2.5 text-sm font-black text-zinc-950 shadow-lg disabled:opacity-45 active:scale-[0.98]"
        >
          {quote === 0
            ? "Apply Styling ($0)"
            : engine.state.cash < quote
            ? `Need $${quote.toLocaleString()} (short $${(quote - engine.state.cash).toLocaleString()})`
            : `🔧 Install Mods & Paint · $${quote.toLocaleString()}`}
        </button>
      </div>
      </div>
      </div>
    </div>
  );
}
