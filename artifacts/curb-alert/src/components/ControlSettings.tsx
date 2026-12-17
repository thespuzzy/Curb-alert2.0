"use client";

import { useEffect, useId, useRef, useState } from "react";

import { DEFAULT_GAMEPAD_BINDINGS, GAMEPAD_ACTIONS, GAMEPAD_BUTTON_NAMES, readGamepad, rebindGamepad, type GamepadAction, type GamepadBindings } from "@/lib/game/gamepad";
import type { ControlValues } from "@/lib/game/controls";

export default function ControlSettings({
  value,
  onChange,
  onClose,
  bindings,
  onBindingsChange,
}: {
  value: ControlValues;
  onChange: (value: ControlValues) => void;
  onClose: () => void;
  bindings: GamepadBindings;
  onBindingsChange: (bindings: GamepadBindings) => void;
}) {
  const [controller, setController] = useState<string | null>(null);
  useEffect(() => {
    const update = () => setController(readGamepad()?.id ?? null);
    update(); const timer = window.setInterval(update, 750);
    return () => window.clearInterval(timer);
  }, []);
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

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

  const setValue = (key: keyof ControlValues, next: number) => {
    onChange({ ...value, [key]: next });
  };

  const renderControl = (key: keyof ControlValues, label: string, help: string) => (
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
      <div className="mt-4">
        <input
          id={`${titleId}-${key}`}
          type="range"
          min={10}
          max={200}
          step={10}
          value={value[key]}
          onChange={(event) => setValue(key, Number(event.currentTarget.value))}
          aria-label={label}
          aria-valuetext={`${value[key]} percent`}
          className="h-8 w-full cursor-pointer touch-pan-y accent-yellow-300 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan-300"
        />
        <div aria-hidden="true" className="flex justify-between font-mono text-[10px] font-bold text-zinc-500">
          <span>10%</span>
          <span>100%</span>
          <span>200%</span>
        </div>
      </div>
    </section>
  );

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-black/75 p-3 backdrop-blur-sm [padding-bottom:calc(0.75rem+env(safe-area-inset-bottom))] [padding-left:calc(0.75rem+env(safe-area-inset-left))] [padding-right:calc(0.75rem+env(safe-area-inset-right))] [padding-top:calc(0.75rem+env(safe-area-inset-top))] sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
        className="my-auto w-full max-w-md overflow-y-auto rounded-2xl border border-white/20 bg-zinc-950/95 p-4 text-white shadow-2xl shadow-black/50 [max-height:calc(100dvh-1.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] sm:p-6"
      >
        <header className="flex items-start justify-between gap-4">
          <div>
            <p className="font-mono text-[10px] font-bold tracking-[0.2em] text-cyan-300">GAME CONTROLS</p>
            <h2 id={titleId} className="mt-1 text-2xl font-black uppercase tracking-tight">Controls &amp; mapping</h2>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close control settings"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/20 bg-white/5 text-xl font-bold text-zinc-200 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-cyan-300"
          >
            <span aria-hidden="true">×</span>
          </button>
        </header>

        <p id={descriptionId} className="mt-3 text-sm leading-relaxed text-zinc-300">
          The left joystick moves you in any direction. Drag open space on the right half to look around; the camera follows you again a moment after you let go. Movement sensitivity changes touch drag response. Driving sensitivity changes steering strength for the joystick and keyboard. Hold Gas to accelerate and Brake to slow down, and keep holding Brake at a standstill to back up; the driving joystick only steers.
        </p>

        <div className="mt-5 space-y-3">
          {renderControl("camera", "Camera sensitivity", "Controls how far the view turns when you drag the right side of the screen. Use 10% for very slow, precise looking. Applies in first and third person.")}
          {renderControl("movement", "Movement sensitivity", "Adjusts the on-foot movement stick.")}
          {renderControl("driving", "Driving sensitivity", "Lower values give gentler turns. Acceleration is reduced below 75% on the lightning bar; 75–100% gives normal acceleration.")}
        </div>

        <section className="mt-5 space-y-3 rounded-xl border border-cyan-300/25 bg-cyan-400/5 p-4">
          <h3 className="font-black text-cyan-200">Controller button mapping</h3>
          <p className="text-xs text-zinc-300">{controller ? `Connected: ${controller}` : "No standard controller detected. Connect one and press a button."}</p>
          <p className="text-xs text-zinc-400">Left stick moves or steers. Right stick controls the camera. Buttons can be swapped below. Menus and interior screens still use touch, mouse or keyboard.</p>
          {(Object.keys(GAMEPAD_ACTIONS) as GamepadAction[]).map(action => <label key={action} className="flex items-center justify-between gap-2 text-sm">
            <span>{GAMEPAD_ACTIONS[action]}</span><select aria-label={GAMEPAD_ACTIONS[action]} className="max-w-40 rounded-lg bg-zinc-800 p-2 text-xs text-white" value={bindings[action]} onChange={event => onBindingsChange(rebindGamepad(bindings, action, Number(event.currentTarget.value)))}>
              {GAMEPAD_BUTTON_NAMES.map((name, i) => <option key={i} value={i}>{name}</option>)}
            </select>
          </label>)}
          <button type="button" onClick={() => onBindingsChange({...DEFAULT_GAMEPAD_BINDINGS})} className="min-h-10 w-full rounded-lg bg-white/10 text-sm font-bold">Reset controller mapping</button>
        </section>
        <p className="mt-4 text-xs leading-relaxed text-zinc-400">Vehicles use automatic gears: hold brake to reverse and press gas to drive forward.</p>

        <footer className="mt-5 flex flex-col-reverse gap-2 border-t border-white/10 pt-4 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={() => onChange({ movement: 100, driving: 100, camera: 50 })}
            className="min-h-11 rounded-lg border border-white/20 bg-white/5 px-4 text-sm font-bold text-zinc-200 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-cyan-300"
          >
            Reset to defaults
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 rounded-lg bg-yellow-300 px-5 text-sm font-black text-zinc-950 transition-transform active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300"
          >
            Done
          </button>
        </footer>
      </div>
    </div>
  );
}
