"use client";

import { useState } from "react";
import type { Engine } from "@/lib/game/engine";
import { CAR_MODELS } from "@/lib/game/vehicles";
import { isCustomized, vehicleStatMultipliers } from "@/lib/game/vehicle-custom";
import VehicleCustomizer from "./VehicleCustomizer";

export default function VehicleGarage({ engine, buildingId, toast, sync }: {
  engine: Engine;
  buildingId: number;
  toast: (message: string, kind?: "good" | "bad" | "info") => void;
  sync: () => Promise<void>;
}) {
  const [, refresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [customTarget, setCustomTarget] = useState<string | null>(null);
  const b = engine.world.buildings[buildingId];
  const vehicles = engine.state.garage.filter(v => v.buildingId === buildingId);
  const near = Math.hypot(engine.x - b.doorX, engine.y - b.doorY) <= 110;
  const nearbyRide = near ? engine.nearbyCustomizableCar() : null;

  const act = async (action: () => string) => {
    setBusy(true);
    toast(action(), "info");
    refresh(v => v + 1);
    try { await sync(); } catch { toast("Vehicle save failed. Stay connected while the game retries.", "bad"); }
    finally { setBusy(false); }
  };

  return (
    <section aria-label={`Garage at ${b.name}`} className="mt-3 rounded-xl border border-cyan-300/25 bg-cyan-950/30 p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-black text-cyan-200">Garage & Mod Bay · {b.name} <span className="text-xs">{vehicles.length}/4</span></h3>
      </div>
      <p className="mt-1 text-xs text-zinc-400">
        {near ? "Stop here with no wanted stars to store, retrieve, or customize your rides." : "Visit this property to store, retrieve, or customize vehicles."}
      </p>

      <div className="mt-2 flex flex-wrap gap-2">
        <button
          disabled={busy || !near || !engine.car}
          onClick={() => act(() => engine.storeVehicle(buildingId))}
          className="min-h-11 rounded-lg bg-cyan-300 px-3 font-bold text-zinc-950 disabled:opacity-40"
        >
          Store current vehicle
        </button>
        {nearbyRide && (
          <button
            type="button"
            disabled={busy || !near}
            onClick={() => setCustomTarget(customTarget === "active" ? null : "active")}
            className="min-h-11 rounded-lg border border-fuchsia-300/40 bg-fuchsia-500/20 px-3 font-bold text-fuchsia-100 disabled:opacity-40"
          >
            {customTarget === "active" ? "Close Customizer" : `🎨 Customize ${CAR_MODELS[nearbyRide.model].name}`}
          </button>
        )}
      </div>

      {customTarget && near && (
        <div className="mt-3 rounded-xl border border-cyan-300/30 bg-zinc-950/85 p-3">
          <VehicleCustomizer
            engine={engine}
            targetId={customTarget}
            toast={toast}
            sync={sync}
            onClose={() => {
              setCustomTarget(null);
              refresh(v => v + 1);
            }}
          />
        </div>
      )}

      {!vehicles.length && <p className="mt-2 text-xs text-zinc-500">No vehicles stored here.</p>}
      {vehicles.map(v => {
        const maxHp = Math.round(CAR_MODELS[v.model].hp * vehicleStatMultipliers(v.custom).hpMul);
        const modded = isCustomized(v.custom);
        return (
          <div key={v.id} className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-black/30 p-2">
            <div className="flex items-center gap-2.5">
              <span
                className="h-5 w-5 shrink-0 rounded-full border border-white/30 shadow"
                style={{ backgroundColor: v.color }}
              />
              <div>
                <p className="font-bold">
                  {CAR_MODELS[v.model].name}
                  {modded && <span className="ml-1.5 rounded bg-fuchsia-500/25 px-1.5 py-0.5 text-[10px] font-black text-fuchsia-200">CUSTOM</span>}
                </p>
                <p className="text-xs text-zinc-400">
                  Condition {Math.round((100 * v.hp) / Math.max(1, maxHp))}%
                  {v.custom?.plate && v.custom.plate !== "7CURB9" ? ` · [${v.custom.plate}]` : ""}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={busy || !near}
                onClick={() => setCustomTarget(customTarget === v.id ? null : v.id)}
                className="min-h-11 rounded-lg border border-cyan-300/30 bg-cyan-400/15 px-2.5 text-xs font-bold text-cyan-100 disabled:opacity-40"
              >
                {customTarget === v.id ? "Close" : "🎨 Mod"}
              </button>
              <button
                disabled={busy || !near || !!engine.car}
                onClick={() => act(() => engine.retrieveVehicle(v.id))}
                className="min-h-11 rounded-lg bg-white/10 px-3 font-bold disabled:opacity-40"
              >
                Retrieve
              </button>
            </div>
          </div>
        );
      })}
    </section>
  );
}
