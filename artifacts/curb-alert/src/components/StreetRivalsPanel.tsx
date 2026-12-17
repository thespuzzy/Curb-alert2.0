"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, Car, Crosshair, Eye, EyeOff, Flag, Handshake, Navigation, RefreshCw, Star, Timer, Trophy } from "lucide-react";
import type { Engine } from "@/lib/game/engine";
import type { StreetDirectory, StreetRace } from "@/lib/game/street-rivals";
import { clearPoliceSight } from "@/lib/game/hiding";

type ToastFn = (msg: string, kind?: "good" | "bad" | "info") => void;

const POLL_MS = 3000;
const HANDOFF_RANGE = 56;
const RACE_RANGE = 105;
const FINISH_RANGE = 80;
const WANTED_RANGE = 470;
const LIST_RANGE = 520;

const errMsg = (e: unknown) => (e instanceof Error && e.message ? e.message : "The street didn't answer. Try again.");

function Label({ children }: { children: ReactNode }) {
  return <div className="mb-1.5 font-mono text-[10px] font-black uppercase tracking-[0.2em] text-zinc-500">{children}</div>;
}

function Chip({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${ok ? "bg-emerald-400/15 text-emerald-300" : "bg-white/5 text-zinc-500"}`}>{children}</span>
  );
}

export default function StreetRivalsPanel({ engine, toast, sync }: { engine: Engine; toast: ToastFn; sync: () => Promise<void> }) {
  const [dir, setDir] = useState<StreetDirectory | null>(null);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [, setTick] = useState(0);

  const mounted = useRef(true);
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const syncRef = useRef(sync);
  syncRef.current = sync;

  const load = useCallback(async (quiet = false) => {
    try {
      const d = await engine.saves.streetList();
      if (!mounted.current) return;
      setDir(d);
      setLoadError("");
    } catch (e) {
      if (mounted.current && !quiet) setLoadError(errMsg(e));
      else if (mounted.current) setLoadError((prev) => prev || errMsg(e));
    }
  }, [engine]);

  useEffect(() => {
    mounted.current = true;
    void load();
    const t = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void load(true);
      setTick((x) => x + 1); // re-read live positions from engine.others
    }, POLL_MS);
    return () => {
      mounted.current = false;
      clearInterval(t);
    };
  }, [load]);

  const act = async (key: string, action: string, extra: Record<string, unknown>) => {
    if (busy) return;
    setBusy(key);
    try {
      const d = await engine.saves.street(action, extra);
      if (!mounted.current) return;
      setDir(d);
      setLoadError("");
      if (d.message) toastRef.current(d.message, "info");
      try {
        await syncRef.current();
      } catch {
        /* server state already adopted */
      }
    } catch (e) {
      toastRef.current(errMsg(e), "bad");
    } finally {
      if (mounted.current) setBusy(null);
    }
  };

  const hit = async (targetId: number) => {
    if (busy) return;
    // Real attack command first; the server validates timing, range, facing and line of sight.
    if (engine.car) engine.driveByAttack();
    else engine.attack();
    await act(`hit-${targetId}`, "hit", { targetId });
  };

  const navigate = (race: StreetRace) => {
    engine.navigation.start(engine.world, engine, race.goal, "Street race checkpoint", 60);
    toastRef.current("Checkpoint marked. Close the menu and drive.", "info");
  };

  if (!dir) {
    if (loadError) {
      return (
        <div className="rounded-xl border border-red-400/30 bg-red-500/10 p-4 text-center" role="alert">
          <AlertTriangle className="mx-auto h-6 w-6 text-red-300" />
          <p className="mt-2 text-sm font-bold text-red-200">Couldn&apos;t load street rivals.</p>
          <p className="mt-1 text-xs text-red-200/70">{loadError}</p>
          <button type="button" data-testid="button-street-retry" onClick={() => void load()} className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-4 py-2 text-sm font-black active:scale-95">
            <RefreshCw className="h-4 w-4" /> Retry
          </button>
        </div>
      );
    }
    return (
      <div className="space-y-2" aria-busy="true" aria-label="Loading street rivals">
        {[0, 1, 2].map((i) => <div key={i} className="h-16 animate-pulse rounded-xl bg-white/5" />)}
      </div>
    );
  }

  const now = Date.now();
  const me = engine.myId;
  const myPos = { x: engine.x, y: engine.y };
  const inCar = !!engine.car;
  const nearby = [...engine.others.values()]
    .map((o) => ({ o, d: Math.hypot(o.x - myPos.x, o.y - myPos.y) }))
    .filter((r) => r.d <= LIST_RANGE)
    .sort((a, b) => a.d - b.d)
    .slice(0, 8);

  const rookies = engine.bots
    .map((b) => ({ b, d: Math.hypot(b.x - myPos.x, b.y - myPos.y) }))
    .filter((r) => r.d <= LIST_RANGE)
    .sort((a, b) => a.d - b.d)
    .slice(0, 6);

  const races = dir.races;
  const incoming = races.filter((r) => r.status === "invited" && r.players[1] === me && r.expiresAt > now);
  const outgoing = races.filter((r) => r.status === "invited" && r.players[0] === me && r.expiresAt > now);
  const active = races.filter((r) => r.status === "active" && r.players.includes(me));
  const finished = races.filter((r) => r.status === "won" || r.status === "declined").slice(0, 5);
  const rivalName = (r: StreetRace) => (r.players[0] === me ? r.names[1] : r.names[0]);
  const pendingWith = (id: number) => races.some((r) => (r.status === "invited" || r.status === "active") && r.players.includes(id) && r.players.includes(me));

  return (
    <div className="space-y-3 text-sm">
      {loadError && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-orange-400/30 bg-orange-500/10 px-3 py-2 text-xs text-orange-200">
          <span>Signal dropped. Showing last known board.</span>
          <button type="button" data-testid="button-street-refresh" onClick={() => void load()} className="font-black underline">Retry</button>
        </div>
      )}

      {dir.message && (
        <div data-testid="text-street-message" className="rounded-xl border border-yellow-300/30 bg-yellow-300/10 px-3 py-2 text-xs font-bold text-yellow-100">{dir.message}</div>
      )}

      <div className="flex gap-2 rounded-xl border border-red-400/30 bg-red-950/30 p-3 text-[11px] leading-snug text-red-100">
        <AlertTriangle className="h-4 w-4 shrink-0 text-red-300" />
        <span>Rival hits are settled by the server. If another player hits you, the game may need to reload to safely apply the result.</span>
      </div>

      {incoming.length > 0 && (
        <div className="rounded-xl border border-cyan-300/40 bg-cyan-500/10 p-3">
          <Label><span className="text-cyan-300">Race challenges</span></Label>
          <div className="grid gap-1.5">
            {incoming.map((r) => (
              <div key={r.id} data-testid={`row-race-invite-${r.id}`} className="flex items-center gap-2 rounded-lg bg-black/40 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-black">{r.names[0]}</div>
                  <div className="font-mono text-[10px] text-zinc-500">Expires in {Math.max(0, Math.ceil((r.expiresAt - now) / 1000))}s</div>
                </div>
                <button type="button" data-testid={`button-race-decline-${r.id}`} disabled={!!busy} onClick={() => void act(`dec-${r.id}`, "raceDecline", { raceId: r.id })} className="rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-bold disabled:opacity-40">Decline</button>
                <button type="button" data-testid={`button-race-accept-${r.id}`} disabled={!!busy} onClick={() => void act(`acc-${r.id}`, "raceAccept", { raceId: r.id })} className="rounded-lg bg-cyan-300 px-2.5 py-1.5 text-xs font-black text-zinc-950 disabled:opacity-40">Race</button>
              </div>
            ))}
          </div>
        </div>
      )}

      {active.length > 0 && (
        <div>
          <Label>Live races</Label>
          <div className="grid gap-2">
            {active.map((r) => {
              const dist = Math.round(Math.hypot(r.goal.x - myPos.x, r.goal.y - myPos.y));
              const canFinish = inCar && dist <= FINISH_RANGE;
              return (
                <div key={r.id} data-testid={`card-race-${r.id}`} className="rounded-xl border border-fuchsia-400/40 bg-gradient-to-br from-fuchsia-500/15 to-transparent p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-black">vs {rivalName(r)}</span>
                    <span className="flex items-center gap-1 font-mono text-[10px] text-zinc-400"><Timer className="h-3 w-3" />{Math.max(0, Math.ceil((r.expiresAt - now) / 1000))}s</span>
                  </div>
                  <div className="mt-1 flex gap-1.5">
                    <Chip ok={inCar}>{inCar ? "In car" : "Need a car"}</Chip>
                    <Chip ok={dist <= FINISH_RANGE}>{dist}m to flag</Chip>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <button type="button" data-testid={`button-race-nav-${r.id}`} onClick={() => navigate(r)} className="flex items-center justify-center gap-1.5 rounded-xl bg-white/10 py-2 text-xs font-black">
                      <Navigation className="h-3.5 w-3.5" /> Route
                    </button>
                    <button type="button" data-testid={`button-race-finish-${r.id}`} disabled={!canFinish || !!busy} onClick={() => void act(`fin-${r.id}`, "raceFinish", { raceId: r.id })} className="flex items-center justify-center gap-1.5 rounded-xl bg-fuchsia-400 py-2 text-xs font-black text-zinc-950 disabled:opacity-35">
                      <Flag className="h-3.5 w-3.5" /> Cross line
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div>
        <Label>On the block</Label>
        {nearby.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/15 px-4 py-6 text-center">
            <Eye className="mx-auto h-7 w-7 text-zinc-600" />
            <p className="mt-2 font-black text-zinc-300">No players nearby.</p>
            <p className="mt-1 text-xs text-zinc-500">Roll up on another player to hand off, race or fight.</p>
          </div>
        ) : (
          <div className="grid gap-2">
            {nearby.map(({ o, d }) => {
              const dm = Math.round(d);
              const canHand = !inCar && !o.inCar && d <= HANDOFF_RANGE;
              const canRace = inCar && o.inCar && d <= RACE_RANGE && !pendingWith(o.id);
              const seen = d <= WANTED_RANGE && clearPoliceSight(engine.world, myPos, o);
              return (
                <div key={o.id} data-testid={`card-rival-${o.id}`} className="rounded-xl border border-white/5 bg-black/30 p-3">
                  <div className="flex items-center gap-2">
                    {o.inCar ? <Car className="h-4 w-4 text-cyan-300" /> : <span className="h-2 w-2 rounded-full bg-emerald-400" />}
                    <span className="min-w-0 flex-1 truncate font-black">{o.name}{o.friend && <span className="ml-1 text-[10px] text-emerald-300">friend</span>}</span>
                    <span className="font-mono text-[10px] text-zinc-500">{dm}m</span>
                  </div>
                  <div className="mt-1 flex items-center gap-1 text-[10px]">
                    {seen ? (
                      o.stars > 0 ? (
                        <span className="flex items-center gap-0.5" data-testid={`text-rival-wanted-${o.id}`} aria-label={`${o.stars} wanted stars`}>
                          {Array.from({ length: o.stars }, (_, i) => <Star key={i} className="h-3 w-3 fill-amber-300 text-amber-300" />)}
                        </span>
                      ) : (
                        <span className="font-mono text-zinc-500">Not wanted</span>
                      )
                    ) : (
                      <span className="flex items-center gap-1 font-mono text-zinc-600"><EyeOff className="h-3 w-3" /> Wanted status unseen</span>
                    )}
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-1.5">
                    <button type="button" data-testid={`button-handoff-${o.id}`} disabled={!canHand || !!busy} title={`On foot, within ${HANDOFF_RANGE}m`} onClick={() => void act(`hand-${o.id}`, "handoff", { targetId: o.id })} className="flex items-center justify-center gap-1 rounded-lg bg-emerald-400/90 py-2 text-[11px] font-black text-zinc-950 disabled:opacity-30">
                      <Handshake className="h-3.5 w-3.5" /> Handoff
                    </button>
                    <button type="button" data-testid={`button-race-invite-${o.id}`} disabled={!canRace || !!busy} title={`Both in cars, within ${RACE_RANGE}m`} onClick={() => void act(`race-${o.id}`, "raceInvite", { targetId: o.id })} className="flex items-center justify-center gap-1 rounded-lg bg-cyan-300 py-2 text-[11px] font-black text-zinc-950 disabled:opacity-30">
                      <Flag className="h-3.5 w-3.5" /> Race
                    </button>
                    <button type="button" data-testid={`button-attack-${o.id}`} disabled={!!busy} onClick={() => void hit(o.id)} className="flex items-center justify-center gap-1 rounded-lg bg-red-600 py-2 text-[11px] font-black text-white disabled:opacity-40">
                      <Crosshair className="h-3.5 w-3.5" /> {busy === `hit-${o.id}` ? "..." : "Attack"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <p className="mt-1.5 font-mono text-[10px] text-zinc-600">Handoff: on foot, {HANDOFF_RANGE}m. Race: both in cars, {RACE_RANGE}m, they must accept. Attack: face them, clear line.</p>
      </div>

      {rookies.length > 0 && (
        <div>
          <Label><span className="text-violet-300">Street rookies 🤖</span></Label>
          <p className="-mt-1 mb-2 text-[11px] text-zinc-500">Local AI holding down the block. Walk up and they wave — or test your hands.</p>
          <div className="grid gap-2">
            {rookies.map(({ b, d }) => (
              <div key={b.id} data-testid={`card-rookie-${b.id}`} className="flex items-center gap-2 rounded-xl border border-violet-400/25 bg-violet-500/10 p-3">
                <span className="h-2 w-2 shrink-0 rounded-full bg-violet-400" />
                <span className="min-w-0 flex-1 truncate font-black">{b.name} <span className="ml-1 text-[10px] font-bold text-violet-300">bot</span></span>
                <span className="font-mono text-[10px] text-zinc-500">{Math.round(d)}m</span>
                <button type="button" data-testid={`button-rookie-track-${b.id}`} onClick={() => {
                  engine.navigation.start(engine.world, engine, { x: b.x, y: b.y }, `Rookie ${b.name}`, 25);
                  toastRef.current(`Tracking ${b.name}. Roll up to say what&apos;s up.`, "info");
                }} className="flex items-center gap-1.5 rounded-lg bg-violet-400/90 px-3 py-2 text-[11px] font-black text-zinc-950 active:scale-95">
                  <Navigation className="h-3.5 w-3.5" /> Track
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {outgoing.length > 0 && (
        <div>
          <Label>Waiting on</Label>
          {outgoing.map((r) => (
            <div key={r.id} className="flex justify-between rounded-lg bg-black/30 px-3 py-2 text-xs">
              <span className="font-bold">{r.names[1]}</span>
              <span className="font-mono text-zinc-500">{Math.max(0, Math.ceil((r.expiresAt - now) / 1000))}s</span>
            </div>
          ))}
        </div>
      )}

      {finished.length > 0 && (
        <div>
          <Label>Recent</Label>
          <div className="divide-y divide-white/5 rounded-xl bg-black/30">
            {finished.map((r) => (
              <div key={r.id} className="flex items-center gap-2 px-3 py-2 text-xs">
                {r.status === "won" ? <Trophy className={`h-3.5 w-3.5 ${r.winner === me ? "text-yellow-300" : "text-zinc-500"}`} /> : <Flag className="h-3.5 w-3.5 text-zinc-600" />}
                <span className="flex-1 truncate">vs {rivalName(r)}</span>
                <span className="font-mono font-bold text-zinc-400">{r.status === "declined" ? "Declined" : r.winner === me ? "Won" : "Lost"}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <button type="button" data-testid="button-street-reload" onClick={() => void load()} className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-white/5 py-2.5 text-xs font-bold text-zinc-400">
        <RefreshCw className="h-3.5 w-3.5" /> Refresh board
      </button>
    </div>
  );
}
