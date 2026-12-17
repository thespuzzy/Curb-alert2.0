"use client";

import * as React from "react";
import type { Engine } from "@/lib/game/engine";
import type { SaveStatus } from "@/lib/game/player-saves";

export interface GameHudProps {
  engine: Engine;
  playerName: string;
  saveStatus: SaveStatus;
  offline: boolean;
  loggingOut: boolean;
  miniRef: React.RefObject<HTMLCanvasElement | null>;
  mapOpen: boolean;
  onMapOpen: () => void;
  miniZoom: number;
  onMiniZoom: (value: number) => void;
  viewHeading?: number;
  onInventory: () => void;
  seasonText: string;
  wipeText: string;
  timeText?: string;
  isNight?: boolean;
  online: number;
  onLogout: () => void;
}

const buttonStyle =
  "flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-white/15 bg-black/80 px-3 text-sm font-bold text-zinc-100 shadow-md shadow-black/30 backdrop-blur-sm transition-colors hover:bg-zinc-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300 active:scale-[0.98] disabled:opacity-35";

function getSaveMessage(
  saveStatus: SaveStatus,
  offline: boolean,
  loggingOut: boolean,
) {
  if (loggingOut) return "Saving before logout…";
  if (saveStatus === "conflict") return "Not saving · reload latest save";
  if (saveStatus === "unauthorized") return "Not saving · session expired";
  if (saveStatus === "trading") return "Trade paused gameplay · open Friends";
  if (offline) return "Offline · progress not saved · retrying";
  if (saveStatus === "error") return "Not saving · keep game open · retrying";
  if (saveStatus === "saving") return "Saving progress…";
  return "Progress saved";
}

export default function GameHud({
  engine,
  saveStatus,
  offline,
  loggingOut,
  miniRef,
  mapOpen,
  onMapOpen,
  miniZoom,
  onMiniZoom,
  viewHeading = 0,
}: GameHudProps) {
  const state = engine.state;
  const isSaveIssue =
    offline ||
    saveStatus === "error" ||
    saveStatus === "unauthorized" ||
    saveStatus === "conflict";

  const mapSize = "min(138px, 36vw, 28vh)";
  // World north is -Y; a zero camera heading faces +X (east).
  const northRotation = (-Math.PI / 2 - viewHeading) * 180 / Math.PI;

  return (
    <div className="safe-top pointer-events-none absolute inset-x-0 top-0 z-20">
      <div
        aria-label="Compass"
        className="pointer-events-none absolute left-1/2 top-[calc(env(safe-area-inset-top)+8px)] flex -translate-x-1/2 flex-col items-center text-white drop-shadow-[0_1px_3px_rgba(0,0,0,.95)]"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="h-6 w-6"
          style={{ transform: `rotate(${northRotation}deg)` }}
        >
          <path d="M12 2 20 21 12 17.2 4 21 12 2Z" fill="currentColor" />
        </svg>
        <span className="text-sm font-black leading-none">N</span>
      </div>

      <div
        data-testid="minimap-hud"
        className="pointer-events-auto absolute right-[calc(3.25rem+env(safe-area-inset-right))] top-[calc(env(safe-area-inset-top)+8px)] flex flex-col items-end"
        style={{ width: mapSize }}
      >
        <button
          type="button"
          onClick={onMapOpen}
          title="Enlarge city map"
          aria-label="Enlarge city map"
          aria-expanded={mapOpen}
          className="relative block aspect-square w-full rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300"
        >
          <canvas
            ref={miniRef}
            width={180}
            height={180}
            className="block h-full w-full rounded-full border-2 border-white/60 bg-zinc-950/80 shadow-lg shadow-black/40"
          />
        </button>
        <div
          data-testid="cash-hud"
          className="pointer-events-none absolute right-[calc(100%+8px)] top-9 text-right [text-shadow:0_1px_4px_rgba(0,0,0,.95)]"
          style={{ width: `min(180px, calc(100vw - ${mapSize} - 76px - env(safe-area-inset-left) - env(safe-area-inset-right)))` }}
        >
          <div className="break-words text-[clamp(1.1rem,4.5vw,1.8rem)] font-black leading-none tabular-nums tracking-tight text-emerald-300">
            ${state.cash.toLocaleString()}
          </div>
          <div className={`mt-1 text-[clamp(.75rem,3.5vw,1rem)] font-medium leading-tight [@media(max-height:499px)]:text-xs ${state.tweak<15 ? "animate-pulse font-black text-red-300" : state.tweak<60 ? "text-amber-200" : "text-white"}`}>
            ENERGY: <span className="tabular-nums">{Math.max(0, Math.min(100, Math.round(state.tweak)))} / 100</span>{state.tweak<15 ? " — EAT!" : ""}
          </div>
          <div
            role="status"
            aria-live="polite"
            data-testid="save-status"
            className={`mt-0.5 text-[clamp(.7rem,3vw,.9rem)] font-semibold leading-tight [@media(max-height:499px)]:text-xs ${
              isSaveIssue ? "text-amber-200" : saveStatus === "saving" ? "text-sky-200" : "text-emerald-300"
            }`}
          >
            {getSaveMessage(saveStatus, offline, loggingOut)}
          </div>
          {state.stars > 0 && (
            <div aria-label={`${state.stars} wanted stars`} className="mt-0.5 flex justify-end gap-0.5 text-sm leading-none">
              {[0, 1, 2, 3, 4].map((star) => (
                <span
                  key={star}
                  aria-hidden="true"
                  className={star < state.stars ? "text-amber-300" : "text-white/25"}
                >
                  ★
                </span>
              ))}
            </div>
          )}
        </div>

      </div>

      <div className="pointer-events-auto absolute right-[calc(0.5rem+env(safe-area-inset-right))] top-[calc(env(safe-area-inset-top)+60px)] z-10 flex flex-col gap-1">
        <button
          type="button"
          aria-label="Zoom in minimap"
          style={{ borderRadius: "50%" }}
          disabled={miniZoom >= 8}
          onClick={() => onMiniZoom(Math.min(8, miniZoom * 2))}
          className={`${buttonStyle} h-10 w-10 min-h-10 min-w-10 rounded-full p-0 text-xl`}
        >
          +
        </button>
        <span aria-live="polite" className="sr-only">
          {miniZoom}×
        </span>
        <button
          type="button"
          aria-label="Zoom out minimap"
          style={{ borderRadius: "50%" }}
          disabled={miniZoom <= 1}
          onClick={() => onMiniZoom(Math.max(1, miniZoom / 2))}
          className={`${buttonStyle} h-10 w-10 min-h-10 min-w-10 rounded-full p-0 text-xl`}
        >
          −
        </button>
      </div>

    </div>
  );
}
