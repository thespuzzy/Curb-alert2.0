"use client";
import CrewPanel from "./CrewPanel";
import StreetRivalsPanel from "./StreetRivalsPanel";

import { useEffect, useState, type ReactNode } from "react";
import { Engine, dealerUnitPrice, fentChance, productSellPrice } from "@/lib/game/engine";
import { DISTRICTS, type Building, type Dealer } from "@/lib/game/world";
import { MISSIONS, missionUnlocked } from "@/lib/game/types";
import InstallApp from "./InstallApp";
import CharacterPreview from "./CharacterPreview";
import VehicleGarage from "./VehicleGarage";
import FriendsList from "./FriendsList";
import MissionList from "./MissionList";
import CommercePanel from "./CommercePanel";
import SkillsPanel from "./SkillsPanel";
import { shopKind } from "@/lib/game/commerce";
import type { Session } from "./Game";
import { ITEMS, LAB_CAP, LAB_COST, LAB_INTERVAL_MS, UPGRADES, carriedFood, isFood } from "@/lib/game/types";
import { AMMO_PACKS, WEAPONS, WEAPON_ORDER } from "@/lib/game/weapons";
import { CAR_MODELS } from "@/lib/game/vehicles";

export type PanelKind = "skills" | "missions" | "stash" | "properties" | "friends" | "leaderboard" | "help" | "crews" | "rivals";
type ToastFn = (msg: string, kind?: "good" | "bad" | "info") => void;

function Sheet({ title, onClose, children }: { title: ReactNode; onClose: () => void; children: ReactNode }) {
  return (
    <div className="absolute inset-0 z-40 flex items-end justify-center bg-black/50 sm:items-center" onPointerDown={onClose}>
      <div
        className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-white/10 bg-zinc-900 p-4 shadow-2xl sm:rounded-2xl"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xl font-black text-yellow-300">{title}</h2>
          <button onClick={onClose} className="rounded-full bg-white/10 px-3 py-1 text-sm font-bold">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Btn({ children, onClick, disabled, tone = "yellow" }: { children: ReactNode; onClick: () => void; disabled?: boolean; tone?: "yellow" | "red" | "green" | "blue" | "gray" }) {
  const tones = {
    yellow: "bg-yellow-300 text-zinc-900",
    red: "bg-red-600 text-white",
    green: "bg-green-500 text-zinc-900",
    blue: "bg-sky-500 text-white",
    gray: "bg-white/10 text-white",
  };
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`rounded-xl px-3 py-2.5 text-sm font-black active:scale-95 disabled:opacity-40 ${tones[tone]}`}
    >
      {children}
    </button>
  );
}

const useRerender = () => {
  const [, set] = useState(0);
  return () => set((x) => x + 1);
};

// ---------------- Dealer ----------------
export function DealerModal({ engine, dealer, onClose, toast }: { engine: Engine; dealer: Dealer; onClose: () => void; toast: ToastFn }) {
  const rerender = useRerender();
  const s = engine.state;
  const loy = s.loyalty[dealer.id] ?? 0;
  const unit = dealerUnitPrice(dealer, loy);
  const risk = Math.round(fentChance(loy) * 100);
  const act = (msg: string) => {
    toast(msg, "info");
    rerender();
  };
  return (
    <Sheet title={`💊 ${dealer.name}`} onClose={onClose}>
      <p className="text-sm text-zinc-400">{DISTRICTS[dealer.district].name} connect</p>
      {MISSIONS.filter(m => m.dealerId === dealer.id).map(m => {
        const locked = !s.done.includes(m.id) && !missionUnlocked(m, s);
        return (
        <div key={m.id} className={`mt-3 rounded-xl border p-3 ${locked ? "border-white/10 bg-white/5" : "border-fuchsia-400/30 bg-fuchsia-500/10"}`}>
          <div className={`font-bold ${locked ? "text-zinc-400" : "text-fuchsia-200"}`}>{locked ? "🔒 " : ""}{m.title}</div>
          <p className="mt-1 text-sm text-zinc-300">{locked ? `${dealer.name} only trusts regulars with this job. Reach loyalty ${m.minLoyalty} to unlock it.` : m.desc}</p>
          <p className="mt-1 text-xs text-zinc-400">{s.done.includes(m.id) ? "Complete" : locked ? `Loyalty ${loy.toFixed(1)} / ${m.minLoyalty}` : `Progress: ${Math.min(s.missions[m.id] ?? 0, m.count)} / ${m.count}`} · ${m.reward} · {m.xp} XP</p>
          {!s.done.includes(m.id) && !locked && <button type="button" className="mt-2 rounded-lg bg-fuchsia-400 px-3 py-2 text-sm font-bold text-zinc-950" onClick={() => { engine.selectMission(m.id); onClose(); }}>Track mission</button>}
        </div>
        );
      })}
      <div className="mt-3 rounded-xl bg-white/5 p-3">
        <div className="flex justify-between text-sm">
          <span>Loyalty</span>
          <span className="font-bold text-fuchsia-300">{loy.toFixed(1)} / 10</span>
        </div>
        <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/10">
          <div className="h-full bg-fuchsia-500" style={{ width: `${loy * 10}%` }} />
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 text-center text-sm">
          <div className="rounded-lg bg-black/30 p-2">
            <div className="text-xs text-zinc-400">Price / bag</div>
            <div className="text-lg font-black text-green-400">${unit}</div>
          </div>
          <div className="rounded-lg bg-black/30 p-2">
            <div className="text-xs text-zinc-400">Fentanyl risk</div>
            <div className={`text-lg font-black ${risk > 20 ? "text-red-400" : risk > 10 ? "text-orange-300" : "text-green-400"}`}>~{risk}%</div>
          </div>
        </div>
        <p className="mt-2 text-xs text-zinc-400">
          Keep coming back and they&apos;ll stop cutting your stuff. Laced bags can hurt you badly, and some of them kill you. Carry Narcan.
        </p>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {[1, 5, 10].map((q) => (
          <Btn key={q} disabled={s.cash < unit * q} onClick={() => act(engine.buyFromDealer(dealer, q))}>
            Buy {q}
            <div className="text-[10px] opacity-70">${unit * q}</div>
          </Btn>
        ))}
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <Btn tone="blue" disabled={s.cash < 75} onClick={() => act(engine.buyNarcan(75))}>
          💉 Narcan $75
        </Btn>
        <Btn tone="green" disabled={s.product <= 0} onClick={() => act(engine.sellProduct(dealer))}>
          Sell product ({s.product}) @ ${productSellPrice(loy)}
        </Btn>
      </div>
      {/* Trade loot for meth */}
      <div className="mt-3 rounded-xl border border-sky-400/30 bg-sky-950/25 p-3">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm font-black text-sky-300">🔁 Trade loot → meth</div>
            <div className="text-[11px] text-zinc-400">
              They pay in bags, not cash! $30+ items start at 1 bag, ~$45 value per bag after.
            </div>
          </div>
          <Btn
            tone="blue"
            disabled={!Object.entries(s.inventory).some(([k]) => engine.methBagsFor(k) > 0)}
            onClick={() => act(engine.tradeAllForMeth(dealer))}
          >
            Trade all
          </Btn>
        </div>
        {Object.keys(s.inventory).filter((k) => (s.inventory[k] ?? 0) > 0).length === 0 ? (
          <p className="mt-2 text-xs text-zinc-400">Bag is empty — dig some trash or hit a house first!</p>
        ) : (
          <div className="mt-2 max-h-40 space-y-1 overflow-y-auto pr-1">
            {Object.entries(s.inventory)
              .filter(([, n]) => (n ?? 0) > 0)
              .map(([k, n]) => {
                const per = engine.methBagsFor(k);
                return (
                  <div key={k} className="flex items-center justify-between rounded-lg bg-black/40 px-2.5 py-1.5 text-xs">
                    <span className="font-bold">
                      {ITEMS[k]?.emoji} {ITEMS[k]?.name ?? k} <span className="text-zinc-400">×{n}</span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className={per ? "font-black text-sky-300" : "text-zinc-500"}>{per ? `→ ${per * n} 🧊` : "too low"}</span>
                      <button
                        disabled={!per}
                        onClick={() => act(engine.tradeItemForMeth(dealer, k, n))}
                        className="rounded bg-sky-500 px-2 py-1 font-black text-white active:scale-95 disabled:opacity-30"
                      >
                        Trade
                      </button>
                    </div>
                  </div>
                );
              })}
          </div>
        )}
      </div>
      <p className="mt-3 text-center text-xs text-zinc-500">
        Cash ${s.cash.toLocaleString()} · Stash 🧊{s.meth} · Narcan {s.narcan}
      </p>
    </Sheet>
  );
}

// ---------------- Building ----------------
export function BuildingModal({
  engine, building: b, token, onClose, onOpenCustomizer, onEnterHouse, toast, sync,
}: { engine: Engine; building: Building; token: string; onClose: () => void; onOpenCustomizer?: () => void; onEnterHouse?: (b: Building) => void; toast: ToastFn; sync: () => Promise<void> }) {
  const rerender = useRerender();
  const [busy, setBusy] = useState(false);
  const s = engine.state;
  const own = engine.owned.get(b.id);
  const mine = own?.ownerId === engine.myId;
  const ready = own?.lab && own.labCollectedAt ? Math.min(LAB_CAP, Math.floor((Date.now() - own.labCollectedAt) / LAB_INTERVAL_MS)) : 0;

  const api = async (action: string) => {
    setBusy(true);
    try {
      const d = await engine.saves.property(action, b.id);
      if (action === "buy") {
        engine.owned.set(b.id, { buildingId: b.id, ownerId: engine.myId, ownerName: "you", lab: false, labCollectedAt: null });
        toast(`🏠 You bought ${b.name}!`, "good");
      } else if (action === "lab") {
        const o = engine.owned.get(b.id);
        if (o) {
          o.lab = true;
          o.labCollectedAt = Date.now();
        }
        toast("🧪 Lab built. It'll start producing product.", "good");
      } else if (action === "collect") {
        const o = engine.owned.get(b.id);
        if (o) o.labCollectedAt = Date.now();
        toast(d.amount > 0 ? `🧪 Collected ${d.amount} product` : "Nothing ready yet", d.amount > 0 ? "good" : "info");
      }
      await sync();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "bad");
    } finally {
      setBusy(false);
      rerender();
    }
  };

  if (b.kind === "hotdog") {
    return (
      <Sheet title="🌭 Casper's Hot Dogs" onClose={onClose}>
        <div className="relative -mx-4 -mt-1 mb-3 h-36 overflow-hidden">
          <div className="absolute inset-0 bg-[url('/interiors/home.jpg')] bg-cover bg-center" />
          <div className="absolute inset-0 bg-gradient-to-t from-zinc-900 to-transparent" />
          <div className="absolute bottom-2 left-4 text-sm font-bold text-yellow-200">🏠 Your home: the back room behind the dumpster</div>
        </div>
        <Btn tone="yellow" disabled={s.cash < 5} onClick={() => { toast(engine.buyHotdog(), "good"); rerender(); }}>
          🌭 Buy a Casper&apos;s Dog: $5 (+25 HP)
        </Btn>
        <div className="mt-3">
          <CommercePanel engine={engine} building={b} toast={toast} sync={sync} />
          <HomeStorage engine={engine} toast={toast} />
          <VehicleGarage engine={engine} buildingId={b.id} toast={toast} sync={sync} />
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet title={b.name} onClose={onClose}>
      <p className="text-sm capitalize text-zinc-400">
        {shopKind(b) === "grocery" ? "🏪 Grocery store" : shopKind(b) === "clothing" ? "👕 Clothing shop" : shopKind(b) === "guns" ? "🔫 Gun shop · weapons & ammo" : shopKind(b) === "mechanics" ? "🛠️ Mechanic shop · mod & repair bay" : b.kind} · {DISTRICTS[b.district].name}
      </p>
      <CommercePanel engine={engine} building={b} toast={toast} sync={sync} />
      <details className="mt-3 rounded-xl border border-white/10 bg-white/5 p-3 text-xs text-zinc-300">
        <summary className="cursor-pointer font-black text-zinc-100">❓ How buying and upgrading a house works</summary>
        <div className="mt-2 space-y-1.5 leading-relaxed">
          <p><b>1. Buy it.</b> Every building has a price. Walk to its door and tap Buy — cash leaves your wallet and the deed is yours for the season.</p>
          <p><b>2. Stash your life.</b> Place boxes inside owned properties to store items separately at each address. Casper’s keeps the original shared stash. Garages hold vehicles.</p>
          <p><b>3. Build a lab.</b> A one-time <b>${LAB_COST.toLocaleString()}</b> turns a property into a meth lab that produces product over time while you are away. Return and tap Collect.</p>
          <p><b>4. Upgrade security.</b> Three tiers per property: reinforced locks → alarm → reinforced doors. Each makes break-ins take longer and raises alarm odds so cops respond.</p>
          <p className="text-zinc-400">Casper&apos;s back room is already safe. Character upgrades (bag, cart, crowbar, gloves) come from pawn shops and follow you everywhere.</p>
        </div>
      </details>
      <div className="mt-3 rounded-xl bg-white/5 p-3 text-sm">
        {own ? (
          <p>
            Owner: <span className={mine ? "font-bold text-yellow-300" : "font-bold text-orange-300"}>{mine ? "YOU" : own.ownerName}</span>
            {own.lab && " · 🧪 Has a lab"}
          </p>
        ) : b.purchasable ? (
          <p>
            For sale: <span className="font-black text-green-400">${b.price.toLocaleString()}</span>
          </p>
        ) : (
          <p>Not for sale.</p>
        )}
      </div>

      <div className="mt-3 grid gap-2">
        {!own && b.purchasable && (
          <Btn disabled={busy || s.cash < b.price} onClick={() => api("buy")}>
            Buy for ${b.price.toLocaleString()} {s.cash < b.price && `(need $${(b.price - s.cash).toLocaleString()} more)`}
          </Btn>
        )}
        {mine && !own?.lab && (
          <Btn tone="blue" disabled={busy || s.cash < LAB_COST} onClick={() => api("lab")}>
            🧪 Build Meth Lab (${LAB_COST.toLocaleString()})
          </Btn>
        )}
        {mine && own?.lab && (
          <Btn tone="green" disabled={busy} onClick={() => api("collect")}>
            🧪 Collect product ({ready}/{LAB_CAP} ready · 1 every {LAB_INTERVAL_MS / 1000}s)
          </Btn>
        )}
        {b.kind === "mechanic" && (
          <div className="rounded-xl border border-cyan-300/30 bg-cyan-950/40 p-3">
            <h3 className="font-black text-cyan-200">🛠️ Mechanic Bay</h3>
            <p className="mt-1 text-xs text-zinc-400">Pull a car or bicycle up to the lift for paint, aero, rims, neon, turbo kits, armor and repairs.</p>
            <Btn tone="blue" onClick={() => onOpenCustomizer?.()}>
              🚗 Open the Mechanic Bay
            </Btn>
          </div>
        )}
        {b.kind === "gunshop" && <GunShop engine={engine} toast={toast} />}
        {b.kind === "pawn" && <PawnShop engine={engine} toast={toast} sync={sync} />}
        {b.kind === "hospital" && (
          <div className="grid grid-cols-2 gap-2">
            <Btn tone="green" disabled={s.cash < 80 || s.health >= 100} onClick={() => { toast(engine.heal(80), "good"); rerender(); }}>
              ❤️ Heal $80
            </Btn>
            <Btn tone="blue" disabled={s.cash < 60} onClick={() => { toast(engine.buyNarcan(60), "good"); rerender(); }}>
              💉 Narcan $60
            </Btn>
          </div>
        )}
        {!mine && b.kind !== "police" && (
          <Btn
            tone="red"
            onClick={() => {
              const err = engine.beginBreakIn(b);
              if (err) toast(err, "bad");
              else toast("🔧 Pick the lock: stay still and set each pin in the green zone.", "info");
              onClose();
            }}
          >
            🔓 Break In{engine.high ? " (⚡ FAST)" : ""}: go inside and pick what to steal
          </Btn>
        )}
      </div>
      {mine && (
        <div className="mt-3">
          <Btn tone="blue" onClick={() => onEnterHouse?.(b)}>🏠 Enter property and manage boxes</Btn>
          <VehicleGarage engine={engine} buildingId={b.id} toast={toast} sync={sync} />
        </div>
      )}
    </Sheet>
  );
}

// ---------------- Gun shop ----------------
function GunShop({ engine, toast }: { engine: Engine; toast: ToastFn }) {
  const rerender = useRerender();
  const s = engine.state;
  const act = (msg: string, kind: "good" | "bad" | "info" = "good") => {
    toast(msg, kind);
    rerender();
  };
  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-red-400/30 bg-gradient-to-br from-red-950/60 to-black/40 p-3">
        <div className="mb-1 flex items-center justify-between">
          <h3 className="font-black text-red-200">🔫 Counter Sales · Weapons</h3>
          <span className="rounded-full bg-black/40 px-2.5 py-0.5 text-xs font-bold text-yellow-300">Ammo: {s.ammo} rds</span>
        </div>
        <p className="mb-2 text-[11px] text-zinc-400">No questions asked. Buying a weapon equips it instantly, and firearms include starter rounds.</p>
        <div className="grid gap-1.5">
          {WEAPON_ORDER.filter((id) => id !== "fists").map((id) => {
            const w = WEAPONS[id];
            const owned = s.weapons.includes(id);
            const equipped = s.equippedWeapon === id;
            return (
              <button
                key={id}
                type="button"
                disabled={!owned && s.cash < w.price}
                onClick={() => act(owned ? engine.equipWeapon(id) : engine.buyWeapon(id))}
                className={`flex items-center gap-3 rounded-lg border p-2 text-left disabled:opacity-45 active:scale-[0.98] ${
                  equipped ? "border-yellow-300/60 bg-yellow-300/10" : "border-white/5 bg-black/30"
                }`}
              >
                <span className="text-2xl">{w.emoji}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold text-white">
                    {w.name} <span className="text-[10px] font-semibold text-zinc-400">· DMG {w.damage}{w.pellets > 1 ? `×${w.pellets}` : ""} · {w.kind === "ranged" ? `RANGE ${w.range}` : `REACH ${w.range}`}</span>
                  </span>
                  <span className="block text-[11px] text-zinc-400">{w.desc}</span>
                </span>
                <span className={`shrink-0 text-xs font-black ${equipped ? "text-yellow-300" : owned ? "text-sky-300" : "text-green-400"}`}>
                  {equipped ? "EQUIPPED" : owned ? "EQUIP" : `$${w.price}`}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="rounded-xl border border-yellow-300/30 bg-yellow-300/5 p-3">
        <h3 className="mb-2 font-black text-yellow-200">🧱 Ammunition</h3>
        <div className="grid grid-cols-2 gap-2">
          {(["small", "large"] as const).map((packId) => {
            const pack = AMMO_PACKS[packId];
            return (
              <button
                key={packId}
                type="button"
                disabled={s.cash < pack.price}
                onClick={() => act(engine.buyAmmo(packId))}
                className="flex items-center gap-2 rounded-lg border border-yellow-300/25 bg-black/40 p-2 text-left disabled:opacity-45 active:scale-95"
              >
                <span className="text-xl">{pack.emoji}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-black text-zinc-100">+{pack.rounds} Rounds</span>
                  <span className="block text-[11px] font-bold text-green-400">${pack.price}</span>
                </span>
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-[11px] text-zinc-400">Ammo is shared across every firearm. Pawn &amp; Chop back rooms still stock it too.</p>
      </div>
    </div>
  );
}

// ---------------- Pawn shop ----------------
function PawnShop({ engine, toast, sync }: { engine: Engine; toast: ToastFn; sync: () => Promise<void> }) {
  const rerender = useRerender();
  const s = engine.state;
  const items = Object.entries(s.inventory).filter(([k, n]) => n > 0 && !isFood(k) && ITEMS[k]);
  const total = items.reduce((a, [k, n]) => a + engine.pawnPrice(k) * n, 0);
  const act = (msg: string, kind: "good" | "bad" | "info" = "good") => {
    toast(msg, kind);
    rerender();
  };
  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-cyan-300/25 bg-cyan-950/25 p-3">
        <h3 className="font-black text-cyan-200">🛠️ Vehicle mods live at Mechanic shops</h3>
        <p className="mt-1 text-xs text-zinc-400">We pawn your junk here — find a teal 🔧 Mechanic shop on the map (or your own Garage) to customize and repair your ride.</p>
      </div>
      <div className="rounded-xl border border-orange-400/30 bg-orange-500/10 p-3">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="font-black text-orange-300">💰 Sell to the Pawn Shop</h3>
          <span className="text-xs text-zinc-400">&quot;No questions asked&quot;</span>
        </div>
        {items.length === 0 ? (
          <p className="text-sm text-zinc-400">You got nothing to sell. Go dig through some trash or break into a house.</p>
        ) : (
          <div className="max-h-56 space-y-1 overflow-y-auto pr-1">
            {items.map(([k, n]) => (
              <div key={k} className="flex items-center gap-2 rounded-lg bg-black/30 px-2 py-1.5 text-sm">
                <span className="text-xl">{ITEMS[k].emoji}</span>
                <span className="flex-1">
                  {ITEMS[k].name} <span className="text-zinc-500">×{n}</span>
                </span>
                <span className="text-xs font-bold text-green-400">${engine.pawnPrice(k)}</span>
                <button onClick={() => act(engine.sellItem(k, 1))} className="rounded-md bg-white/10 px-2 py-1 text-xs font-bold active:scale-95">
                  Sell 1
                </button>
                {n > 1 && (
                  <button onClick={() => act(engine.sellItem(k, n))} className="rounded-md bg-green-600 px-2 py-1 text-xs font-bold active:scale-95">
                    All
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        <div className="mt-2">
          <Btn tone="green" disabled={total <= 0} onClick={() => act(engine.sellJunk())}>
            💰 Sell everything: ${total.toLocaleString()}
          </Btn>
        </div>
      </div>
      <div className="rounded-xl border border-red-400/30 bg-red-500/10 p-3">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="font-black text-red-200">🔫 Backroom Armory & Ammo</h3>
          <span className="rounded-full bg-black/40 px-2.5 py-0.5 text-xs font-bold text-yellow-300">
            Ammo: {s.ammo} rds
          </span>
        </div>
        <div className="mb-2 grid grid-cols-2 gap-2">
          {(["small", "large"] as const).map((packId) => {
            const pack = AMMO_PACKS[packId];
            return (
              <button
                key={packId}
                type="button"
                disabled={s.cash < pack.price}
                onClick={() => act(engine.buyAmmo(packId))}
                className="flex items-center gap-2 rounded-lg border border-yellow-300/25 bg-black/40 p-2 text-left disabled:opacity-45 active:scale-95"
              >
                <span className="text-xl">{pack.emoji}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-black text-zinc-100">+{pack.rounds} Rounds</span>
                  <span className="block text-[11px] font-bold text-green-400">${pack.price}</span>
                </span>
              </button>
            );
          })}
        </div>
        <div className="grid gap-1.5">
          {WEAPON_ORDER.filter((id) => id !== "fists").map((id) => {
            const w = WEAPONS[id];
            const owned = s.weapons.includes(id);
            const equipped = s.equippedWeapon === id;
            return (
              <button
                key={id}
                type="button"
                disabled={!owned && s.cash < w.price}
                onClick={() => act(owned ? engine.equipWeapon(id) : engine.buyWeapon(id))}
                className={`flex items-center gap-3 rounded-lg border p-2 text-left disabled:opacity-45 active:scale-[0.98] ${
                  equipped ? "border-yellow-300/60 bg-yellow-300/10" : "border-white/5 bg-black/30"
                }`}
              >
                <span className="text-2xl">{w.emoji}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold text-white">
                    {w.name}{" "}
                    <span className="text-[10px] font-semibold text-zinc-400">
                      · DMG {w.damage}{w.pellets > 1 ? `×${w.pellets}` : ""}
                    </span>
                  </span>
                  <span className="block text-[11px] text-zinc-400">{w.desc}</span>
                </span>
                <span className={`shrink-0 text-xs font-black ${equipped ? "text-yellow-300" : owned ? "text-sky-300" : "text-green-400"}`}>
                  {equipped ? "EQUIPPED" : owned ? "EQUIP" : `$${w.price}`}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="rounded-xl bg-white/5 p-3">
        <h3 className="mb-2 font-black text-white">🛠️ Gear for sale</h3>
        <div className="grid gap-2">
          {Object.entries(UPGRADES).map(([id, u]) => {
            const owned = s.upgrades.includes(id);
            return (
              <button
                key={id}
                disabled={owned || s.cash < u.price}
                onClick={() => act(engine.buyUpgrade(id))}
                className="flex items-center gap-3 rounded-lg bg-black/30 p-2 text-left disabled:opacity-50 active:scale-[0.98]"
              >
                <span className="text-2xl">{u.emoji}</span>
                <span className="flex-1">
                  <span className="block text-sm font-bold">{u.name}</span>
                  <span className="block text-[11px] text-zinc-400">{u.desc}</span>
                </span>
                <span className={`text-sm font-black ${owned ? "text-zinc-400" : "text-green-400"}`}>{owned ? "OWNED" : `$${u.price}`}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ---------------- Home storage ----------------
function HomeStorage({ engine, toast }: { engine: Engine; toast: ToastFn }) {
  const rerender = useRerender();
  const s = engine.state;
  const carry = Object.entries(s.inventory).filter(([k, n]) => n > 0 && ITEMS[k]);
  const stored = Object.entries(s.storage.items).filter(([k, n]) => n > 0 && ITEMS[k]);
  const row = (k: string, n: number, side: "carry" | "store") => (
    <div key={k} className="flex items-center gap-2 rounded-lg bg-black/30 px-2 py-1 text-xs">
      <span className="text-lg">{ITEMS[k].emoji}</span>
      <span className="flex-1 truncate">
        {ITEMS[k].name} <span className="text-zinc-500">×{n}</span>
      </span>
      <button
        onClick={() => {
          if (side === "carry") engine.storeItem(k, n);
          else {
            const err = engine.takeItem(k, n);
            if (err) toast(err, "bad");
          }
          rerender();
        }}
        className={`rounded-md px-2 py-1 font-bold active:scale-95 ${side === "carry" ? "bg-sky-600" : "bg-amber-500 text-zinc-900"}`}
      >
        {side === "carry" ? "Stash →" : "← Take"}
      </button>
    </div>
  );
  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-sky-400/30 bg-sky-500/10 p-3">
        <div className="mb-1 flex items-center justify-between">
          <h3 className="font-black text-sky-300">📦 Your Stash Spot</h3>
          <span className="text-[11px] text-zinc-400">Safe if you die or get busted</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <div className="mb-1 text-[11px] font-bold text-zinc-400">
              ON YOU · ⚖ {engine.carried}/{engine.capacity}
            </div>
            <div className="max-h-48 space-y-1 overflow-y-auto">{carry.length ? carry.map(([k, n]) => row(k, n, "carry")) : <p className="text-xs text-zinc-500">Empty pockets</p>}</div>
          </div>
          <div>
            <div className="mb-1 text-[11px] font-bold text-zinc-400">STASHED</div>
            <div className="max-h-48 space-y-1 overflow-y-auto">{stored.length ? stored.map(([k, n]) => row(k, n, "store")) : <p className="text-xs text-zinc-500">Nothing stashed</p>}</div>
          </div>
        </div>
        <div className="mt-2">
          <Btn tone="blue" disabled={!carry.length} onClick={() => { engine.storeAll(); toast("📦 Stashed everything.", "good"); rerender(); }}>
            📦 Stash all items
          </Btn>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 text-center text-xs sm:grid-cols-4">
        {(
          [
            ["💵 Cash", `$${s.cash}`, `$${s.storage.cash}`, () => engine.moveCash(true, s.cash), () => engine.moveCash(false, s.storage.cash)],
            ["🧊 Meth", `${s.meth}`, `${s.storage.meth}`, () => engine.moveDrugs(true, "meth", s.meth), () => engine.moveDrugs(false, "meth", s.storage.meth)],
            ["🧪 Product", `${s.product}`, `${s.storage.product}`, () => engine.moveDrugs(true, "product", s.product), () => engine.moveDrugs(false, "product", s.storage.product)],
            ["🔫 Ammo", `${s.ammo}`, `${s.storage.ammo}`, () => engine.moveAmmo(true, s.ammo), () => engine.moveAmmo(false, s.storage.ammo)],
          ] as [string, string, string, () => void, () => void][]
        ).map(([label, on, st, put, take]) => (
          <div key={label} className="rounded-lg bg-white/5 p-2">
            <div className="font-bold">{label}</div>
            <div className="text-[10px] text-zinc-400">
              On you {on} · Stash {st}
            </div>
            <div className="mt-1 flex gap-1">
              <button onClick={() => { put(); rerender(); }} className="flex-1 rounded bg-sky-600 py-1 font-bold active:scale-95">Stash</button>
              <button onClick={() => { take(); rerender(); }} className="flex-1 rounded bg-amber-500 py-1 font-bold text-zinc-900 active:scale-95">Take</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------- Panels ----------------
export function PanelModal({
  kind, engine, token, myName, onClose, toast, sync, onLogout, session, onSessionChange, openWardrobe, onTutorial,
}: {
  kind: PanelKind; engine: Engine; token: string; myName: string; onClose: () => void; toast: ToastFn; sync: () => Promise<void>; onLogout: () => void;
  session: Session; onSessionChange: (s: Session) => void; openWardrobe: () => void; onTutorial: () => void;
}) {
  const titles: Record<PanelKind, string> = {
    rivals: "Street Rivals",
    crews: "Street Crews",
    skills: "Character Skills",
    missions: "📋 Missions",
    stash: "🎒 Inventory",
    properties: "🏠 My Properties",
    friends: "🤝 Friends",
    leaderboard: "🏆 Season Leaderboard",
    help: "❓ Account & How to Play",
  };
  return (
    <Sheet title={titles[kind]} onClose={onClose}>
      {kind === "skills" && <SkillsPanel engine={engine} />}
      {kind === "crews" && <CrewPanel engine={engine} toast={toast} sync={sync} />}
      {kind === "rivals" && <StreetRivalsPanel engine={engine} toast={toast} sync={sync} />}
      {kind === "missions" && <MissionList engine={engine} onClose={onClose} />}
      {kind === "stash" && <Stash engine={engine} toast={toast} />}
      {kind === "properties" && <Properties engine={engine} token={token} toast={toast} sync={sync} />}
      {kind === "friends" && <FriendsList token={token} toast={toast} engine={engine} />}
      {kind === "leaderboard" && <Leaderboard myName={myName} />}
      {kind === "help" && (
        <>
          <Account session={session} onSessionChange={onSessionChange} onLogout={onLogout} toast={toast} openWardrobe={openWardrobe} />
          <button onClick={onTutorial} className="min-h-11 w-full rounded-xl bg-yellow-300 px-4 py-3 font-black text-zinc-950">
            Review tutorial
          </button>
          <Help onLogout={onLogout} />
        </>
      )}
    </Sheet>
  );
}

function Stash({ engine, toast }: { engine: Engine; toast: ToastFn }) {
  const rerender = useRerender();
  const s = engine.state;
  const items = Object.entries(s.inventory).filter(([k, n]) => n > 0 && ITEMS[k]);
  const total = items.reduce((a, [k, n]) => a + (ITEMS[k]?.value ?? 1) * n, 0);
  const cap = engine.capacity;
  const carried = engine.carried;
  const storedCount = Object.entries(s.storage.items).filter(([k]) => ITEMS[k]).reduce((a, [, n]) => a + n, 0);
  const highLeft = Math.max(0, Math.ceil(engine.highUntil - engine.time));
  return (
    <div className="space-y-3 text-sm">
      {/* drugs */}
      <div className="rounded-xl border border-sky-400/30 bg-gradient-to-br from-sky-500/15 to-fuchsia-500/10 p-3">
        <div className="flex items-center justify-between">
          <div>
            <div className="font-black text-sky-300">⚡ Your Stash</div>
            <div className="text-xs text-zinc-300">
              🧊 {s.meth} street bag{s.meth === 1 ? "" : "s"} · 🧪 {s.product} pure · 💉 {s.narcan} Narcan
            </div>
            <div className="mt-0.5 text-[11px] text-zinc-400">
              {highLeft > 0 ? `⚡ HIGH for ${highLeft}s: 1.75× run speed, fast break-ins & grabs` : "Getting high boosts run speed, break-in speed and grab speed."}
            </div>
          </div>
          <button
            disabled={s.meth + s.product <= 0}
            onClick={() => {
              engine.useMeth();
              rerender();
            }}
            className="rounded-xl bg-sky-500 px-4 py-3 text-sm font-black text-white shadow-lg disabled:opacity-40 active:scale-95"
          >
            ⚡ DO METH
          </button>
        </div>
        {s.laced > 0 && <p className="mt-1 text-[11px] text-red-300">⚠️ Some of your street bags might be laced with fentanyl.</p>}
      </div>

      {/* weapons & ammo holster */}
      <div className="rounded-xl border border-red-400/25 bg-red-500/10 p-3">
        <div className="mb-2 flex items-center justify-between">
          <div className="font-black text-red-200">🔫 Weapons & Ammo</div>
          <span className="rounded-full bg-black/40 px-2.5 py-0.5 text-xs font-bold text-yellow-300">
            {s.ammo} rounds carried
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {s.weapons.map((id) => {
            const w = WEAPONS[id];
            const active = s.equippedWeapon === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  toast(engine.equipWeapon(id), "info");
                  rerender();
                }}
                className={`min-h-10 rounded-xl border px-3 py-1.5 text-xs font-black transition active:scale-95 ${
                  active
                    ? "border-yellow-300 bg-yellow-300 text-zinc-950 shadow"
                    : "border-white/15 bg-black/35 text-zinc-200 hover:bg-white/10"
                }`}
              >
                {w.emoji} {w.shortName}
              </button>
            );
          })}
        </div>
        <p className="mt-1.5 text-[11px] text-zinc-400">
          Equipped: <b className="text-zinc-200">{WEAPONS[s.equippedWeapon].name}</b> · {WEAPONS[s.equippedWeapon].desc} Buy more weapons and ammo at any 💰 Pawn & Chop shop.
        </p>
      </div>

      {/* bag */}
      <div className="rounded-xl border border-amber-300/15 bg-white/5 p-3">
        <div className="mb-1 flex items-center justify-between font-bold">
          <span>🎒 Carried load {s.cartEquipped ? "· 🛒 cart" : s.upgrades.includes("duffel") ? "· 👜 duffel" : ""}</span>
          <span className={carried > cap * 0.85 ? "text-red-400" : "text-zinc-300"}>
            ⚖ {carried}/{cap}
          </span>
        </div>
        <div
          className="mb-1 h-2.5 overflow-hidden rounded-full bg-black/35 ring-1 ring-white/10"
          role="progressbar"
          aria-label="Carried weight"
          aria-valuemin={0}
          aria-valuemax={Math.ceil(cap)}
          aria-valuenow={Math.min(Math.ceil(cap), Math.ceil(carried))}
        >
          <div
            className={`h-full rounded-full transition-[width] duration-300 ${carried > cap * 0.85 ? "bg-red-400" : s.cartEquipped ? "bg-sky-300" : "bg-yellow-300"}`}
            style={{ width: `${Math.min(100, Math.max(0, (carried / cap) * 100))}%` }}
          />
        </div>
        <div className="mb-2 flex justify-between text-[10px] text-zinc-400">
          <span>{Math.round((carried / cap) * 100)}% loaded</span>
          <span>{Math.max(0, Math.floor(cap - carried))} weight free</span>
        </div>
        {s.upgrades.includes("cart") ? (
          <div className="mb-3 flex items-center gap-2 rounded-lg border border-sky-300/20 bg-sky-500/10 p-2">
            <div className="min-w-0 flex-1">
              <div className="text-xs font-black text-sky-200">🛒 Shopping cart · {s.cartEquipped ? "with you" : "put away"}</div>
              <p className="mt-0.5 text-[10px] leading-snug text-zinc-300">
                {s.cartEquipped
                  ? "One shared inventory; +60 capacity stacks with duffel and scavenging skills. Put it away only when your bag can hold the full load."
                  : "Equip it for +60 capacity on top of duffel and scavenging skills. Items stay in your carried inventory."}
              </p>
            </div>
            <button
              type="button"
              aria-label={s.cartEquipped ? "Put cart away" : "Equip cart"}
              aria-pressed={s.cartEquipped}
              onClick={() => {
                const message = engine.equipCart(!s.cartEquipped);
                const failed = message.startsWith("Your bag") || message.startsWith("Buy a shopping");
                toast(message, failed ? "bad" : "good");
                rerender();
              }}
              className={`min-h-11 shrink-0 rounded-lg px-3 py-2 text-xs font-black active:scale-95 ${s.cartEquipped ? "bg-amber-300 text-zinc-900" : "bg-sky-400 text-zinc-950"}`}
            >
              {s.cartEquipped ? "Put away" : "Equip cart"}
            </button>
          </div>
        ) : (
          <p className="mb-2 text-[10px] leading-snug text-zinc-400">
            Your carried bag grows with its load. A duffel adds capacity; cart capacity stacks with it and scavenging skills.
          </p>
        )}
        {items.length === 0 ? (
          <p className="text-xs text-zinc-400">Empty. Go dig through some trash, grab a curb alert, or break into a house.</p>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {items.map(([k, n]) => (
              <div key={k} className="relative rounded-xl bg-black/40 p-2 text-center ring-1 ring-white/10">
                <div className="text-3xl">{ITEMS[k].emoji}</div>
                <div className="mt-1 truncate text-[11px] font-bold">{ITEMS[k].name}</div>
                <div className="text-[10px] text-zinc-400">
                  <span className="text-green-400">${ITEMS[k].value}</span> · ⚖{ITEMS[k].w}
                </div>
                <span className="absolute right-1 top-1 rounded-full bg-yellow-300 px-1.5 text-[10px] font-black text-zinc-900">×{n}</span>
                {isFood(k) ? (
                  <button
                    type="button"
                    disabled={!!carriedFood(k) && s.health >= 100}
                    aria-label={k === "hotdog" ? "Eat" : `Eat ${ITEMS[k].name}`}
                    onClick={() => {
                      toast(k === "hotdog" ? engine.eatHotdog() : engine.eatFood(k), "good");
                      rerender();
                    }}
                    className="mt-1 min-h-11 w-full rounded bg-amber-500 py-1 text-xs font-bold text-zinc-900 disabled:opacity-40"
                  >
                    {carriedFood(k) && s.health >= 100 ? "Full health" : `Eat${carriedFood(k) ? ` +${Math.min(100 - s.health, carriedFood(k)!.heal)} HP` : ""}`}
                  </button>
                ) : (
                  <button
                    onClick={() => {
                      toast(engine.dropItem(k, 1), "info");
                      rerender();
                    }}
                    className="mt-1 w-full rounded bg-white/10 py-0.5 text-[10px] font-bold text-zinc-300"
                  >
                    Drop
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        <div className="mt-2 flex justify-between text-xs text-zinc-400">
          <span>Pawn value: <b className="text-green-400">${total.toLocaleString()}</b></span>
          <span>📦 {storedCount} items + ${s.storage.cash} stashed at Casper&apos;s</span>
        </div>
      </div>

      {s.upgrades.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {s.upgrades.map((u) => (
            <span key={u} className="rounded-full bg-white/10 px-2 py-1 text-xs">
              {UPGRADES[u]?.emoji} {UPGRADES[u]?.name}
            </span>
          ))}
        </div>
      )}

      <div className="rounded-xl bg-white/5 p-3">
        <div className="mb-2 font-bold">Season stats · {s.xp} XP</div>
        <div className="grid grid-cols-2 gap-1 text-xs text-zinc-300">
          <span>🗑️ Trash dug: {s.stats.trash}</span>
          <span>🛋️ Curb alerts: {s.stats.curbs}</span>
          <span>👛 Pickpockets: {s.stats.pickpockets}</span>
          <span>🔓 Break-ins: {s.stats.breakins}</span>
          <span>🚗 Cars stolen: {s.stats.cars}</span>
          <span>🔧 Cars chopped: {s.stats.chops}</span>
          <span>👊 KOs: {s.stats.kills}</span>
          <span>👮 Cops dropped: {s.stats.cops}</span>
          <span>🎨 Rides modded: {s.stats.mods}</span>
          <span>🚔 Busted: {s.stats.busts}</span>
          <span>💀 Deaths: {s.stats.deaths} (☠️ {s.stats.ods} ODs)</span>
        </div>
      </div>
    </div>
  );
}

function Properties({ engine, token, toast, sync }: { engine: Engine; token: string; toast: ToastFn; sync: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const mine = [...engine.owned.values()].filter((o) => o.ownerId === engine.myId);
  const total = mine.reduce((a, o) => a + (engine.world.buildings[o.buildingId]?.price ?? 0), 0);
  const collectAll = async () => {
    setBusy(true);
    try {
      const d = await engine.saves.property("collectAll");
      toast(d.amount ? `🧪 Collected ${d.amount} product from all labs` : "Nothing ready yet", d.amount ? "good" : "info");
      await sync();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "bad");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2 text-sm">
      <p className="text-xs text-zinc-400">
        Every building on the map is for sale. Walk up to its door to buy it. Build a lab in any property you own to cook pure product, with no fentanyl risk. You can use it or sell it to dealers.
      </p>
      <div className="flex items-center justify-between rounded-xl bg-white/5 p-3">
        <span>
          {mine.length} properties · ${total.toLocaleString()}
        </span>
        <Btn tone="green" disabled={busy || !mine.some((o) => o.lab)} onClick={collectAll}>
          Collect all labs
        </Btn>
      </div>
      <VehicleGarage engine={engine} buildingId={engine.world.home.id} toast={toast} sync={sync} />
      {mine.length === 0 && <p className="text-center text-zinc-500">You don&apos;t own anything yet. Start with a cheap Skid Row trap house.</p>}
      {mine.map((o) => {
        const b = engine.world.buildings[o.buildingId];
        if (!b) return null;
        const ready = o.lab && o.labCollectedAt ? Math.min(LAB_CAP, Math.floor((Date.now() - o.labCollectedAt) / LAB_INTERVAL_MS)) : 0;
        return (
          <div key={o.buildingId} className="rounded-lg bg-black/30 p-2">
            <div>
              <div className="font-bold">{b.name}</div>
              <div className="text-xs capitalize text-zinc-400">
                {b.kind} · {DISTRICTS[b.district].name}
              </div>
            </div>
            <div className="text-right text-xs">{o.lab ? <span className="text-sky-300">🧪 {ready}/{LAB_CAP}</span> : <span className="text-zinc-500">no lab</span>}</div>
            <VehicleGarage engine={engine} buildingId={b.id} toast={toast} sync={sync} />
          </div>
        );
      })}
    </div>
  );
}

function Leaderboard({ myName }: { myName: string }) {
  const [rows, setRows] = useState<{ name: string; netWorth: number; properties: number; xp: number }[] | null>(null);
  useEffect(() => {
    fetch("/api/leaderboard")
      .then((r) => r.json())
      .then((d) => setRows(d.rows ?? []))
      .catch(() => setRows([]));
  }, []);
  return (
    <div className="space-y-1 text-sm">
      <p className="mb-2 text-xs text-zinc-400">Net worth is cash plus property. The board resets with the monthly wipe.</p>
      {rows === null && <p className="text-zinc-500">Loading…</p>}
      {rows?.map((r, i) => (
        <div key={r.name} className={`flex items-center justify-between rounded-lg p-2 ${r.name === myName ? "bg-yellow-300/15" : "bg-black/30"}`}>
          <span>
            <span className="inline-block w-7 font-black text-zinc-400">{i < 3 ? ["🥇", "🥈", "🥉"][i] : `${i + 1}.`}</span>
            {r.name}
          </span>
          <span className="text-right">
            <span className="font-bold text-green-400">${r.netWorth.toLocaleString()}</span>
            <span className="ml-2 text-xs text-zinc-500">🏠{r.properties}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

function Account({
  session, onSessionChange, onLogout, toast, openWardrobe,
}: { session: Session; onSessionChange: (s: Session) => void; onLogout: () => void; toast: ToastFn; openWardrobe: () => void }) {
  const [cur, setCur] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(!session.hasPassword);
  const call = async (body: Record<string, unknown>) => {
    const r = await fetch("/api/profile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: session.token, ...body }) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error ?? "Failed");
    return d;
  };
  const savePw = async () => {
    if (pw.length < 6) return toast("Password must be at least 6 characters", "bad");
    if (pw !== pw2) return toast("Passwords don't match", "bad");
    setBusy(true);
    try {
      await call({ password: pw, currentPassword: cur });
      onSessionChange({ ...session, hasPassword: true });
      toast("🔐 Password saved. You can log in from any device now.", "good");
      setCur("");
      setPw("");
      setPw2("");
      setOpen(false);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "bad");
    } finally {
      setBusy(false);
    }
  };
  const input = "w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm outline-none focus:border-yellow-300";
  return (
    <div className="mb-3 space-y-3">
      <div className="flex items-center gap-3 rounded-2xl bg-gradient-to-br from-fuchsia-600/20 to-yellow-400/10 p-3 ring-1 ring-white/10">
        <CharacterPreview look={session.look} focus="head" className="h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-black/40" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-lg font-black">{session.name}</div>
          <div className="text-xs text-zinc-400">{session.hasPassword ? "🔐 Account secured" : "⚠️ No password set"}</div>
          <button onClick={openWardrobe} className="mt-2 rounded-lg bg-yellow-300 px-3 py-1.5 text-xs font-black text-zinc-900 active:scale-95">
            👕 Customize character
          </button>
        </div>
      </div>
      <div className="rounded-xl bg-white/5 p-3">
        <button onClick={() => setOpen((v) => !v)} className="flex w-full items-center justify-between text-left font-black text-white">
          <span>🔐 {session.hasPassword ? "Change password" : "Set a password"}</span>
          <span className="text-zinc-400">{open ? "▾" : "▸"}</span>
        </button>
        {!session.hasPassword && <p className="mt-1 text-xs text-orange-300">Without a password, you can only play on this device.</p>}
        {open && (
          <div className="mt-2 space-y-2">
            {session.hasPassword && <input type="password" value={cur} onChange={(e) => setCur(e.target.value)} placeholder="Current password" autoComplete="current-password" className={input} />}
            <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="New password (6+ characters)" autoComplete="new-password" className={input} />
            <input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} placeholder="Confirm new password" autoComplete="new-password" className={input} />
            <Btn disabled={busy} onClick={savePw}>
              Save password
            </Btn>
          </div>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Btn tone="gray" onClick={onLogout}>
          🚪 Log out
        </Btn>
        <Btn
          tone="gray"
          disabled={busy || !session.hasPassword}
          onClick={async () => {
            setBusy(true);
            try {
              const d = await call({ logoutEverywhere: true });
              localStorage.setItem("tweaker_token", d.token);
              onSessionChange({ ...session, token: d.token });
              toast("Logged out of all other devices.", "good");
              setTimeout(() => window.location.reload(), 800);
            } catch (e) {
              toast(e instanceof Error ? e.message : "Failed", "bad");
            } finally {
              setBusy(false);
            }
          }}
        >
          📵 Log out other devices
        </Btn>
      </div>
    </div>
  );
}

function Help({ onLogout }: { onLogout: () => void }) {
  return (
    <div className="space-y-3 text-sm text-zinc-300">
      <div className="rounded-xl bg-white/5 p-3">
        <h3 className="mb-1 font-black text-white">Controls</h3>
        <p><b>Menu:</b> the single Menu button on the left opens Friends, character customization, graphics, sensitivity, audio settings, the home route, missions, skills, inventory, properties, leaderboard, and help.</p>
        <p><b>Audio:</b> music plays only in menus. Open Menu → Audio settings to mute everything or adjust sound effects and menu music separately. Your preferences stay on this device. Tap or press a key to enable audio.</p>
        <p>📱 Drag on the left side of the screen to move in any direction, and drag open space on the right side to look around. Use the yellow button to interact, 👊 to punch, and ⚡ to hit your stash.</p>
        <p>⌨️ WASD/arrows to move · E to interact · F/Space to punch · Q to hit.</p>
        <p><b>Driving:</b> the left joystick only steers, and steering gets gentler the faster you go. Hold Gas to accelerate and Brake to slow down. Keep holding Brake once you have stopped to back up; press Gas to drive forward again. Brake takes priority if both are held. Gears change automatically. Keyboard: W/Up for gas, S/Down for brake and reverse, and A/D or Left/Right to steer.</p>
      </div>
      <div className="rounded-xl bg-white/5 p-3">
        <h3 className="mb-1 font-black text-white">Survival</h3>
        <p>⚡ Your tweak meter drains over time. Above 60 you&apos;re fast and hit hard. Under 15 you crash. At 0 you&apos;re fiending and losing health.</p>
        <p>💊 Dealers (purple) sell bags. Higher loyalty means cheaper bags and less fentanyl. Laced bags can hurt you badly or kill you, so carry 💉 Narcan.</p>
        <p>🧪 Product from your own lab is pure and gets used first.</p>
      </div>
      <div className="rounded-xl bg-white/5 p-3">
        <h3 className="mb-1 font-black text-white">Hustles</h3>
        <p>🗑️ Trash cans and dumpsters refill every 2 minutes. 🛋️ Curb alerts (yellow glow) rotate every 2.5 minutes and every player sees the same ones. 🔴 CHARITY piles are worth stealing, but get you 2 stars if someone sees you.</p>
        <p>👛 Pickpocket, 🔓 break in, 🚗 steal cars. Witnesses and alarms bring ★ stars. Stay out of police sight to lose them. If a cop grabs you on foot, you&apos;re busted.</p>
        <p>💰 Sell junk at pawn shops (orange dots on the minimap). 🏥 St. Mercy heals you.</p>
      </div>
      <div className="rounded-xl bg-white/5 p-3">
        <h3 className="mb-1 font-black text-white">🌭 Home: Casper&apos;s Hot Dogs</h3>
        <p>You crash in the back room of Casper&apos;s on Skid Row (the 🌭 on the minimap). Dig through the dumpster out back, buy $5 dogs for health, and <b>stash your stuff</b>: items, cash, meth and product. Stashed stuff is safe if you die or get busted. You can also stash things at any property you buy.</p>
        <p>🎒 Your bag has limited space (⚖ weight). Buy a 👜 Duffel Bag or a 🛒 Shopping Cart at any pawn shop to carry more.</p>
      </div>
      <div className="rounded-xl bg-white/5 p-3">
        <h3 className="mb-1 font-black text-white">🔓 Break-ins</h3>
        <p>Walk up to any door and choose Break In. Stand still while you jimmy the lock. Once inside, you&apos;re looking at the room: <b>tap the items you want to steal</b> before the timer runs out. Big stuff takes longer to grab and fills your bag faster.</p>
        <p>If the alarm trips, the timer is short. If you&apos;re still inside when it hits zero, you get flushed out with stars on your head.</p>
        <p>⚡ While you&apos;re high, you run 1.75× faster, break in about 3× faster and grab loot 2× faster.</p>
      </div>
      <div className="rounded-xl bg-white/5 p-3">
        <h3 className="mb-1 font-black text-white">🚗 Grand Theft Auto</h3>
        <p><b>Parked cars:</b> find a screwdriver (slow), a car jiggler (faster, less alarm risk), or matching model keys (fastest, no alarm). Tools are reusable; the best matching tool is selected automatically. Search trash, curb piles and pickpockets. Stand still until the progress bar fills.</p>
        <p><b>Bicycles:</b> find them on neighborhood curbs, walk up and steal one without tools. Ride with the same movement controls and dismount with the action button.</p>
        <p><b>Garages:</b> stop near Casper&apos;s or a property you own with no wanted stars. Tap Store vehicle. Each garage holds four cars or bicycles, saved between visits. Retrieve them through My properties or the property&apos;s Garage menu; they appear at the nearby curb.</p>
        <p><b>Maps and friends:</b> use +/− to zoom the minimap; tap it to open the draggable city map. Friends are green, other players pink, pawn shops orange. Use the handshake tab on the left to add players by name or remove friends.</p>
        <p>🚗 <b>Traffic:</b> walk in front of a car until it stops, then carjack it. The driver gets yanked out, and you get a star for sure.</p>
        <p>💥 Cars take damage. They smoke, then catch fire, then explode. Get out in time!</p>
        <p>💰 Drive into any <b>Pawn &amp; Chop</b> and chop the car for cash. Price depends on the model (sports cars pay the most) and its condition. You have to lose the cops first. Use [G] or the Exit button to get out next to a chop shop.</p>
        <p>🚓 Cops can drag you out of a stopped car. At 3+ stars, cruisers will try to PIT you.</p>
      </div>
      <div className="rounded-xl bg-white/5 p-3">
        <h3 className="mb-1 font-black text-white">🔫 Weapons & Custom Rides</h3>
        <p><b>Armory:</b> visit any 💰 Pawn &amp; Chop shop to buy Bats, Switchblades, Stun Guns, 9mm Burners, Sawed-Off Shotguns, Micro SMGs, and Ammo Clips. Tap the weapon pill next to the Attack button (or press Tab) to switch weapons on the fly. Hold Attack to spray rapid-fire weapons, or tap Drive-By while driving with a 1-handed firearm.</p>
        <p><b>Street events:</b> watch for cash spills, supply crates, keys-in-ignition rides, and temporary police crackdowns. Use TRACK on the event banner to find a pickup before its timer runs out. Weapons affect the city&apos;s pedestrians, police, and vehicles; player-versus-player combat is not enabled.</p>
        <p><b>Vehicle Customization:</b> pull up to a teal 🛠️ <b>Mechanic shop</b> (or Casper&apos;s / your own Garage) to open the full-screen Mechanic Bay — respray with Matte, Metallic, Pearlescent or Chrome finishes, add GT Spoilers, Racing Stripes, Gold/Neon Rims, Underglow, Limo Tint, Vanity Plates, Twin-Turbo kits, and Steel Ram Bars, then repair battle damage.</p>
      </div>
      <div className="rounded-xl bg-white/5 p-3">
        <h3 className="mb-1 font-black text-white">Seasons</h3>
        <p>📅 On the 1st of every month (UTC), everyone&apos;s cash, stash, properties, and missions wipe. Friends and lifetime character skills stay.</p>
        <p>Open Skills to see Scavenging, Lockpicking, Hotwiring, Driving, Fitness and Stealth. Train through completed searches, break-ins, tool-assisted theft, controlled travel and real police escapes. Levels 0–10 give small capped bonuses, separate from seasonal mission XP. Skills survive death, arrest, logout and monthly resets, and follow this character on other devices. New characters start fresh.</p>
      </div>
      <div className="rounded-xl bg-white/5 p-3">
        <h3 className="mb-1 font-black text-white">Graphics &amp; Camera</h3>
        <p>The game stays in third-person view, including while driving. Use the left joystick to move or steer. Drag open space anywhere on the right half to look around: the view turns as far as your finger moves. Let go and, after a moment, the camera eases back behind the way you are walking or driving. Buttons and the map still work without moving the camera. Your health bar is beneath your character. The round minimap is upper right, with cash and numeric energy beneath it; the north compass is top center. Open Inventory or Log out from Menu. Graphics quality in Menu cycles HIGH/MEDIUM/LOW. HIGH enables full PBR roads, sky reflections, 2K soft shadows, neon bloom and filmic color grading; MEDIUM keeps PBR reflections and soft shadows tuned for mobile; use LOW on older phones.</p>
        <p>🌙 There&apos;s a 24-minute day/night cycle. At night fewer witnesses can see you, so it&apos;s the best time to commit crimes.</p>
      </div>
      <InstallApp compact />
      <button onClick={onLogout} className="hidden">
        Log out
      </button>
      <p className="text-center text-[10px] text-zinc-500">Satire. Real addiction help: SAMHSA 1-800-662-4357.</p>
    </div>
  );
}
