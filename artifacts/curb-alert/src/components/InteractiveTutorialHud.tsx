"use client";

import { useEffect, useRef, useState } from "react";
import { Car, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Compass, Footprints, Hand, Search, Users, X } from "lucide-react";
import type { Engine } from "@/lib/game/engine";
import { INTERACTIVE_STEPS, TOTAL_INTERACTIVE_STEPS } from "@/lib/game/interactive-tutorial";

const STEP_ICONS = { movement: Footprints, camera: Compass, scavenge: Search, combat: Hand, vehicle: Car, syndicate: Users } as const;

function iconFor(id: string) {
  return STEP_ICONS[id as keyof typeof STEP_ICONS] ?? Compass;
}

type Props = {
  engine: Engine;
  menuOpen: boolean;
  review?: boolean;
  onClose?: () => void;
  /** Actual renderer yaw in radians. */
  cameraYaw?: () => number;
  /** True only while the player is actively dragging / turning the camera. */
  cameraActive?: () => boolean;
};

/**
 * Live training HUD. The shared engine owns step, progress and rewards.
 * This component only reads them and forwards real player input signals
 * (camera look degrees, menu opened) through engine.trainingLook / trainingMenu.
 */
export default function InteractiveTutorialHud({ engine, menuOpen, review = false, onClose, cameraYaw, cameraActive }: Props) {
  const [minimized, setMinimized] = useState(false);
  const [snap, setSnap] = useState(() => ({ step: engine.state.trainingStep ?? 0, progress: engine.state.trainingProgress ?? 0 }));
  const [reviewIdx, setReviewIdx] = useState(0);

  const yawRef = useRef(cameraYaw);
  yawRef.current = cameraYaw;
  const activeRef = useRef(cameraActive);
  activeRef.current = cameraActive;
  const lastYaw = useRef<number | null>(null);
  const pendingDeg = useRef(0);
  const menuSent = useRef(false);

  // Poll authoritative engine progress + forward camera look deltas.
  useEffect(() => {
    const t = setInterval(() => {
      const step = Math.floor(engine.state.trainingStep ?? 0);
      const progress = engine.state.trainingProgress ?? 0;
      setSnap((p) => (p.step === step && p.progress === progress ? p : { step, progress }));

      const getYaw = yawRef.current;
      if (review || step !== 1 || !getYaw) {
        lastYaw.current = null;
        pendingDeg.current = 0;
        return;
      }
      const yaw = getYaw();
      if (!Number.isFinite(yaw)) return;
      const prev = lastYaw.current;
      lastYaw.current = yaw;
      if (prev === null) return;
      // Only count turns produced by an active camera gesture, never auto-follow.
      if (!activeRef.current?.()) return;
      let d = Math.abs(yaw - prev) % (Math.PI * 2);
      if (d > Math.PI) d = Math.PI * 2 - d;
      pendingDeg.current += (d * 180) / Math.PI;
      if (pendingDeg.current >= 1) {
        const send = Math.min(90, pendingDeg.current);
        pendingDeg.current = 0;
        engine.trainingLook(send);
      }
    }, 100);
    return () => clearInterval(t);
  }, [engine, review]);

  // Menu lesson: report once per menu opening.
  useEffect(() => {
    if (!menuOpen) {
      menuSent.current = false;
      return;
    }
    if (!review && snap.step === 5 && !menuSent.current) {
      menuSent.current = true;
      engine.trainingMenu();
    }
  }, [menuOpen, snap.step, review, engine]);

  if (!review && snap.step >= TOTAL_INTERACTIVE_STEPS) return null;

  const idx = review ? reviewIdx : Math.min(TOTAL_INTERACTIVE_STEPS - 1, Math.max(0, snap.step));
  const def = INTERACTIVE_STEPS[idx];
  const Icon = iconFor(def.id);
  const progress = Math.min(def.targetCount, Math.max(0, Math.round(snap.progress)));
  const pct = Math.min(100, Math.round((progress / def.targetCount) * 100));

  return (
    <section
      aria-label={review ? "Training review" : "Street training"}
      data-testid="hud-training"
      className="pointer-events-auto absolute left-3 top-[calc(env(safe-area-inset-top)+3.5rem)] z-30 w-72 max-w-[85vw] overflow-hidden rounded-2xl border border-yellow-300/35 bg-zinc-950/85 text-white shadow-[0_12px_40px_rgba(0,0,0,0.5)] backdrop-blur-md"
    >
      <div className="grid grid-cols-6 gap-0.5 bg-black/40 p-1">
        {INTERACTIVE_STEPS.map((s, i) => (
          <span
            key={s.id}
            className={`h-1 rounded-full ${
              review ? (i === idx ? "bg-cyan-300" : "bg-white/15") : i < idx ? "bg-emerald-400" : i === idx ? "bg-yellow-300" : "bg-white/10"
            }`}
          />
        ))}
      </div>
      <div className="flex items-center gap-2 px-3 py-2">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-yellow-300/30 bg-yellow-300/10 text-yellow-300">
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="font-mono text-[9px] font-black uppercase tracking-[0.2em] text-yellow-300/80">
            {review ? "Review" : "Training area"} {String(idx + 1).padStart(2, "0")}/{String(TOTAL_INTERACTIVE_STEPS).padStart(2, "0")}
          </div>
          <div className="truncate text-sm font-black">{def.title}</div>
        </div>
        <button
          type="button"
          data-testid="button-training-minimize"
          onClick={() => setMinimized((m) => !m)}
          aria-label={minimized ? "Expand training" : "Minimize training"}
          className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-zinc-300 active:scale-95"
        >
          {minimized ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
        </button>
        {review && onClose && (
          <button
            type="button"
            data-testid="button-training-close"
            onClick={onClose}
            aria-label="Close training review"
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-zinc-300 active:scale-95"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {!minimized && (
        <div className="space-y-2.5 border-t border-white/10 px-3 pb-3 pt-2.5">
          <p className="text-xs leading-snug text-zinc-100">{def.instruction}</p>

          {!review && (
            <div aria-live="polite">
              <div className="mb-1 flex justify-between font-mono text-[10px] font-bold text-zinc-400">
                <span>PROGRESS</span>
                <span data-testid="text-training-progress" className="tabular-nums text-yellow-300">
                  {progress}/{def.targetCount} {def.unit}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full origin-left rounded-full bg-gradient-to-r from-yellow-300 to-emerald-400 transition-transform duration-200"
                  style={{ transform: `scaleX(${pct / 100})` }}
                />
              </div>
            </div>
          )}

          <p className="border-l-2 border-fuchsia-400/60 pl-2 text-[11px] leading-snug text-zinc-400">{def.hint}</p>

          {review ? (
            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                data-testid="button-training-prev"
                disabled={idx === 0}
                onClick={() => setReviewIdx((i) => Math.max(0, i - 1))}
                className="flex min-h-9 items-center gap-1 rounded-lg bg-white/10 px-2.5 text-xs font-black disabled:opacity-30"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Prev
              </button>
              <button
                type="button"
                data-testid="button-training-next"
                disabled={idx >= TOTAL_INTERACTIVE_STEPS - 1}
                onClick={() => setReviewIdx((i) => Math.min(TOTAL_INTERACTIVE_STEPS - 1, i + 1))}
                className="flex min-h-9 items-center gap-1 rounded-lg bg-cyan-300 px-2.5 text-xs font-black text-zinc-950 disabled:opacity-30"
              >
                Next <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {(idx === 2 || idx === 4) && <button type="button" className="min-h-10 w-full rounded-lg bg-cyan-300/15 text-xs font-bold text-cyan-200" onClick={() => engine.trackTraining()}>Show training route</button>}
              <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-zinc-500">Private training area. Finish all lessons to enter the city. Rewards pay out on completion.</p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
