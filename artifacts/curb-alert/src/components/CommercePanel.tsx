"use client";

import { useState } from "react";
import { CLOTHING, FOOD, SECURITY, CAMERA_COST, hasSecurityCameras, securityLevel, shopKind } from "@/lib/game/commerce";
import type { Engine } from "@/lib/game/engine";
import type { Look } from "@/lib/game/look";
import type { Building } from "@/lib/game/world";

type Toast = (msg: string, kind?: "good" | "bad" | "info") => void;

export default function CommercePanel({
  engine,
  building,
  toast,
  sync,
}: {
  engine: Engine;
  building: Building;
  toast: Toast;
  sync: () => Promise<void>;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);
  const state = engine.state;
  const kind = shopKind(building);
  const own = engine.owned.get(building.id);
  const isMine = own?.ownerId === engine.myId;
  const isHome = building.id === engine.world.home.id;
  const canSecure = isMine && !isHome;
  const level = securityLevel(state, building.id);
  const nextUpgrade = SECURITY[level];
  const health = Math.max(0, Math.min(100, state.health));
  const money = state.cash;

  const transact = async (action: string, itemName: string, refresh = false) => {
    if (busy) return;
    setBusy(action);
    try {
      await engine.saves.property(action, building.id);
      if (refresh) await sync();
      toast(`${itemName} ${action === "security" ? "installed" : "ready"}.`, "good");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Purchase could not be completed.", "bad");
    } finally {
      setBusy(null);
    }
  };

  const ownedClothes = new Set(state.ownedClothes);
  const matchesLook = (look: Partial<Look>) =>
    Object.entries(look).every(([key, value]) => engine.look[key as keyof typeof engine.look] === value);

  if (!kind && !canSecure) return isHome
    ? <p className="mb-3 text-xs text-zinc-400">Casper’s back room is already safe from break-ins. Buy a property to install your own locks, alarm and reinforced doors.</p>
    : null;

  return (
    <section className="max-h-[82vh] space-y-4 overflow-y-auto rounded-2xl border border-white/10 bg-zinc-900 p-4 text-zinc-100 shadow-2xl">
      <header className="flex items-start justify-between gap-3 border-b border-white/10 pb-3">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-amber-300">Neighborhood commerce</p>
          <h2 className="mt-1 text-xl font-black leading-tight">{building.name}</h2>
          <p className="mt-1 text-xs capitalize text-zinc-400">
            {kind === "grocery" ? "Grocery counter" : kind === "clothing" ? "Clothing boutique" : isHome ? "Casper's home" : "Property"}
          </p>
        </div>
        <div className="shrink-0 rounded-xl border border-emerald-400/20 bg-emerald-400/10 px-3 py-2 text-right">
          <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">Cash</div>
          <div className="font-mono text-lg font-black text-emerald-300">${money.toLocaleString()}</div>
        </div>
      </header>

      {kind === "grocery" && (
        <section className="space-y-3" aria-labelledby="food-title">
          <div className="flex items-end justify-between gap-3">
            <div>
              <h3 id="food-title" className="text-base font-black">Food to go</h3>
              <p className="text-xs text-zinc-400">Eat now or pack food for later. Health cannot exceed 100.</p>
            </div>
            <span className="font-mono text-sm font-bold text-rose-200">{health} / 100 HP</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-black/40 ring-1 ring-white/10">
            <div
              className="h-full rounded-full bg-rose-400 transition-[width] duration-300"
              style={{ width: `${health}%` }}
            />
          </div>
          <label className="flex items-center justify-between gap-2 text-xs text-zinc-300">
            <span>Pack quantity · Bag {engine.carried}/{engine.capacity}</span>
            <select aria-label="Pack quantity" value={quantity} disabled={!!busy} onChange={e => setQuantity(Number(e.target.value))} className="min-h-11 rounded-lg bg-zinc-800 px-3">
              {[1, 2, 3, 5, 10].map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <div className="space-y-2">
            {Object.entries(FOOD).map(([id, food]) => {
              const actualHeal = Math.min(food.heal, 100 - health);
              const affordable = money >= food.price;
              return (
                <div key={id} className="grid grid-cols-[40px_minmax(0,1fr)] items-center gap-3 rounded-xl border border-white/8 bg-black/25 p-2.5">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-rose-300/10 font-mono text-sm font-black text-rose-200">
                    +{food.heal}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-bold">{food.name}</div>
                    <div className="text-xs text-zinc-400">
                      {actualHeal > 0 ? `Restores ${actualHeal} HP` : "No healing while health is full"}
                    </div>
                  </div>
                  <div className="col-span-2 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void transact(`carry:${id}:${quantity}`, `${quantity}× ${food.name} packed`)}
                      disabled={!!busy || money < food.price * quantity || engine.carried + food.w * quantity > engine.capacity}
                      className="min-h-11 rounded-lg bg-emerald-300 px-3 py-2 text-xs font-black text-zinc-950 disabled:bg-zinc-700 disabled:text-zinc-400"
                      aria-label={`Pack ${quantity} ${food.name} for $${food.price * quantity}`}
                    >
                      {busy === `carry:${id}:${quantity}` ? "Packing…" : `Pack ${quantity} · $${food.price * quantity}`}
                    </button>
                    <button
                      type="button"
                      onClick={() => void transact(`food:${id}`, food.name)}
                      disabled={!!busy || health >= 100 || !affordable}
                      className="min-h-11 min-w-[88px] rounded-lg bg-amber-300 px-3 py-2 text-sm font-black text-zinc-950 transition-transform active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-zinc-700 disabled:text-zinc-400"
                      aria-label={`Buy and eat ${food.name} for $${food.price}`}
                    >
                      {busy === `food:${id}` ? "Buying…" : `Eat · $${food.price}`}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          <p className="text-xs text-zinc-400">Packed food uses bag space ({Object.values(FOOD).map(f => `${f.name}: ${f.w}`).join(" · ")}). Open your Stash to eat it, or keep it in home storage. Food cannot be pawned or traded.</p>
          {health >= 100 && <p className="rounded-lg bg-rose-400/10 px-3 py-2 text-xs text-rose-200">You are at full health. Save your cash for later.</p>}
          {money < Math.min(...Object.values(FOOD).map((food) => food.price)) && (
            <p className="text-xs text-zinc-500">Not enough cash for the least expensive item.</p>
          )}
        </section>
      )}

      {kind === "clothing" && (
        <section className="space-y-4" aria-labelledby="clothes-title">
          <div>
            <h3 id="clothes-title" className="text-base font-black">Wear something new</h3>
            <p className="text-xs text-zinc-400">Purchases equip immediately. Owned pieces can be worn again for free.</p>
          </div>
          <div>
            <p className="mb-2 text-[10px] font-black uppercase tracking-[0.18em] text-sky-200">Individual pieces</p>
            <div className="space-y-2">
              {Object.entries(CLOTHING).filter(([id]) => id !== "street" && id !== "smart").map(([id, item]) => {
                const owned = ownedClothes.has(id);
                const equipped = matchesLook(item.look);
                const price = owned ? 0 : item.price;
                return (
                  <div key={id} className="flex min-h-[68px] items-center gap-3 rounded-xl border border-white/8 bg-black/25 p-2.5">
                    <div className="h-10 w-10 shrink-0 rounded-lg border border-white/15 bg-gradient-to-br from-sky-300/25 to-indigo-500/30" />
                    <div className="min-w-0 flex-1">
                      <div className="font-bold">{item.name}</div>
                      <div className="text-xs text-zinc-400">{equipped ? "Currently wearing" : owned ? "Owned · free to re-equip" : `$${item.price}`}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void transact(`clothes:${id}`, item.name)}
                      disabled={!!busy || equipped || (!owned && money < item.price)}
                      className={`min-h-11 min-w-[88px] rounded-lg px-3 py-2 text-sm font-black transition-transform active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-zinc-700 disabled:text-zinc-400 ${equipped ? "bg-zinc-700 text-zinc-300" : "bg-sky-300 text-zinc-950"}`}
                    >
                      {busy === `clothes:${id}` ? "Saving…" : equipped ? "Wearing" : owned ? "Equip free" : `Buy $${item.price}`}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
          <div>
            <p className="mb-2 text-[10px] font-black uppercase tracking-[0.18em] text-violet-200">Complete outfits</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {(["street", "smart"] as const).map((id) => {
                const item = CLOTHING[id];
                const owned = ownedClothes.has(id);
                const equipped = matchesLook(item.look);
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => void transact(`clothes:${id}`, item.name)}
                    disabled={!!busy || equipped || (!owned && money < item.price)}
                    className="min-h-[76px] rounded-xl border border-violet-300/15 bg-violet-300/[0.07] p-3 text-left transition-transform active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-55"
                  >
                    <span className="block font-black">{item.name}</span>
                    <span className="mt-1 block text-xs text-zinc-400">
                      {busy === `clothes:${id}` ? "Saving…" : equipped ? "Currently wearing" : owned ? "Owned · equip free" : `Full look · $${item.price}`}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {canSecure && (
        <section className="space-y-3 border-t border-white/10 pt-4" aria-labelledby="security-title">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 id="security-title" className="text-base font-black">Property security</h3>
              <p className="mt-1 text-xs text-zinc-400">{isHome ? "Casper's home" : "Owned property"} · Level {level} of 3</p>
            </div>
            <div className="flex gap-1.5 pt-1" aria-label={`Security level ${level} of 3`}>
              {[1, 2, 3].map((step) => (
                <span key={step} className={`h-2 w-5 rounded-full ${step <= level ? "bg-amber-300" : "bg-white/15"}`} />
              ))}
            </div>
          </div>
          <div className="space-y-2">
            {SECURITY.map((upgrade, index) => {
              const step = index + 1;
              const active = level >= step;
              return (
                <div key={upgrade.name} className={`rounded-xl border p-3 ${active ? "border-amber-300/25 bg-amber-300/[0.07]" : "border-white/8 bg-black/20"}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-bold">{upgrade.name}</div>
                      <p className="mt-0.5 text-xs leading-relaxed text-zinc-400">{upgrade.description}</p>
                    </div>
                    <span className={`shrink-0 rounded-md px-2 py-1 text-[10px] font-black uppercase tracking-wider ${active ? "bg-amber-300/15 text-amber-200" : "bg-white/5 text-zinc-500"}`}>
                      {active ? "Installed" : `Level ${step}`}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
          {nextUpgrade ? (
            <button
              type="button"
              onClick={() => void transact("security", nextUpgrade.name, true)}
              disabled={!!busy || money < nextUpgrade.price}
              className="min-h-11 w-full rounded-xl bg-amber-300 px-4 py-3 text-sm font-black text-zinc-950 transition-transform active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-zinc-700 disabled:text-zinc-400"
            >
              {busy === "security" ? "Installing…" : `Install ${nextUpgrade.name} · $${nextUpgrade.price}`}
            </button>
          ) : (
            <div className="rounded-xl border border-emerald-300/20 bg-emerald-300/[0.07] px-3 py-3 text-sm font-bold text-emerald-200">
              Maximum security installed
            </div>
          )}
          {money < (nextUpgrade?.price ?? 0) && nextUpgrade && (
            <p className="text-xs text-zinc-500">You need ${(nextUpgrade.price - money).toLocaleString()} more.</p>
          )}
          <div className="rounded-xl border border-sky-300/25 bg-sky-400/5 p-3">
            <h4 className="font-bold text-sky-200">📹 Security cameras</h4>
            <p className="mt-1 text-xs text-zinc-400">Report attempted break-ins immediately. Mansions come with cameras.</p>
            {hasSecurityCameras(state, building) ? <p className="mt-2 text-xs font-bold text-emerald-300">Installed</p> :
              <button type="button" disabled={!!busy || money < CAMERA_COST} onClick={() => void transact("security_camera", "Security cameras", true)} className="mt-2 min-h-11 w-full rounded-xl bg-sky-300 px-3 py-2 text-sm font-bold text-zinc-950 disabled:bg-zinc-700 disabled:text-zinc-400">Install cameras · ${CAMERA_COST}</button>}
          </div>
          <p className="text-[11px] leading-relaxed text-zinc-500">
            Security slows break-ins and improves alarm response. It does not make a property immune to theft.
          </p>
        </section>
      )}

      {kind === null && !canSecure && (
        <div className="rounded-xl border border-white/10 bg-black/20 px-4 py-5 text-center">
          <p className="font-bold text-zinc-200">Nothing for sale here</p>
          <p className="mt-1 text-xs text-zinc-500">Visit a grocery store, clothing shop, or a property you own.</p>
        </div>
      )}
    </section>
  );
}
