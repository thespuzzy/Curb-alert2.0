"use client";

import { useEffect, useId, useRef } from "react";

type AudioValues = { muted: boolean; effects: number; music: number };

export default function AudioSettings({
  value,
  onChange,
  onClose,
  onTest,
  statusText,
}: {
  value: AudioValues;
  onChange: (value: AudioValues) => void;
  onClose: () => void;
  onTest: () => void;
  statusText: string;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onCloseRef.current = onClose;
    onChangeRef.current = onChange;
  }, [onClose, onChange]);

  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;

      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.getAttribute("aria-hidden") !== "true");

      if (!focusable.length) {
        event.preventDefault();
        dialog.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      if (previouslyFocused?.isConnected) previouslyFocused.focus();
    };
  }, []);

  const setValue = (key: "effects" | "music", next: number) => {
    onChangeRef.current({ ...value, [key]: Math.max(0, Math.min(100, Math.round(next))) });
  };

  const renderLevel = (key: "effects" | "music", label: string, help: string) => (
    <section className="rounded-xl border border-white/15 bg-white/[0.045] p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-black uppercase tracking-wide text-white">{label}</h3>
          <p className="mt-1 text-xs leading-relaxed text-zinc-300">{help}</p>
        </div>
        <output
          htmlFor={`${titleId}-${key}`}
          className="shrink-0 rounded-md border border-yellow-300/50 bg-yellow-300/10 px-2 py-1 font-mono text-sm font-bold tabular-nums text-yellow-200"
          aria-live="polite"
        >
          {value[key]}%
        </output>
      </div>
      <div className="mt-3">
        <input
          id={`${titleId}-${key}`}
          type="range"
          min={0}
          max={100}
          step={1}
          value={value[key]}
          onChange={(event) => setValue(key, Number(event.currentTarget.value))}
          aria-label={label}
          aria-valuetext={`${value[key]} percent`}
          className="h-8 w-full cursor-pointer touch-pan-y accent-yellow-300 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan-300"
        />
        <div aria-hidden="true" className="flex justify-between font-mono text-[10px] font-bold text-zinc-500">
          <span>0%</span>
          <span>50%</span>
          <span>100%</span>
        </div>
      </div>
    </section>
  );

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-black/75 p-3 backdrop-blur-sm [padding-bottom:calc(0.75rem+env(safe-area-inset-bottom))] [padding-left:calc(0.75rem+env(safe-area-inset-left))] [padding-right:calc(0.75rem+env(safe-area-inset-right))] [padding-top:calc(0.75rem+env(safe-area-inset-top))]"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onCloseRef.current();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
        className="my-auto w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-white/20 bg-zinc-950/95 p-4 text-white shadow-2xl shadow-black/50 [max-height:calc(100dvh-1.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] sm:p-6"
      >
        <header className="flex items-start justify-between gap-4">
          <div>
            <p className="font-mono text-[10px] font-bold tracking-[0.2em] text-cyan-300">GAME AUDIO</p>
            <h2 id={titleId} className="mt-1 text-2xl font-black uppercase tracking-tight">Audio settings</h2>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={() => onCloseRef.current()}
            aria-label="Close audio settings"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-white/20 bg-white/5 text-xl font-bold text-zinc-200 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-cyan-300"
          >
            <span aria-hidden="true">×</span>
          </button>
        </header>

        <p id={descriptionId} className="mt-3 text-sm leading-relaxed text-zinc-300">
          Set the mix for your game. Menu music plays only while you are in menus.
        </p>
        <section className="mt-3 rounded-xl border border-cyan-300/25 bg-cyan-300/5 p-3">
          <button type="button" onClick={onTest}
            className="min-h-11 w-full rounded-lg bg-cyan-200 px-3 text-sm font-black text-zinc-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
            Enable &amp; test sound
          </button>
          <p role="status" aria-live="polite" className="mt-2 text-xs leading-relaxed text-zinc-300">{statusText}</p>
          <p className="mt-1 text-[10px] text-zinc-400">Plays a chime and unmutes sound effects. Music volume stays unchanged.</p>
        </section>

        <label className="mt-5 flex min-h-14 cursor-pointer items-center justify-between gap-4 rounded-xl border border-yellow-300/35 bg-yellow-300/[0.07] px-4 py-3">
          <span>
            <span className="block text-sm font-black uppercase tracking-wide text-white">Mute all audio</span>
            <span className="mt-0.5 block text-xs leading-relaxed text-zinc-300">Silence sound effects and music.</span>
          </span>
          <input
            type="checkbox"
            checked={value.muted}
            onChange={(event) => onChangeRef.current({ ...value, muted: event.currentTarget.checked })}
            aria-label="Mute all audio"
            className="h-6 w-6 shrink-0 cursor-pointer accent-yellow-300 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan-300"
          />
        </label>

        <div className="mt-3 space-y-3">
          {renderLevel("effects", "Sound effects", "Gameplay sounds, impacts, and other effects.")}
          {renderLevel("music", "Menu music", "Music is heard only while browsing menus.")}
        </div>

        <footer className="mt-5 flex justify-end border-t border-white/10 pt-4">
          <button
            type="button"
            onClick={() => onCloseRef.current()}
            className="min-h-11 w-full rounded-lg bg-yellow-300 px-5 text-sm font-black text-zinc-950 transition-transform active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300 sm:w-auto"
          >
            Close audio settings
          </button>
        </footer>
      </div>
    </div>
  );
}
