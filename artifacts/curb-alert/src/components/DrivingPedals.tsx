"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";

type Pedal = "gas" | "brake";
type HoldState = {
  pointers: Set<number>;
  keys: Set<string>;
};

export default function DrivingPedals({
  onGasChange,
  onBrakeChange,
  reverse,
  disabled = false,
}: {
  onGasChange: (pressed: boolean) => void;
  onBrakeChange: (pressed: boolean) => void;
  reverse: boolean;
  disabled?: boolean;
}) {
  const [pressed, setPressed] = useState({ gas: false, brake: false });
  const holds = useRef<Record<Pedal, HoldState>>({
    gas: { pointers: new Set(), keys: new Set() },
    brake: { pointers: new Set(), keys: new Set() },
  });
  const callbacks = useRef({ onGasChange, onBrakeChange });
  callbacks.current = { onGasChange, onBrakeChange };
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;

  const notify = useCallback((pedal: Pedal, value: boolean) => {
    if (pedal === "gas") callbacks.current.onGasChange(value);
    else callbacks.current.onBrakeChange(value);
    setPressed((current) => current[pedal] === value ? current : { ...current, [pedal]: value });
  }, []);

  const hasHold = useCallback((pedal: Pedal) => {
    const hold = holds.current[pedal];
    return hold.pointers.size > 0 || hold.keys.size > 0;
  }, []);

  const addHold = useCallback((pedal: Pedal, kind: "pointer" | "key", id: number | string) => {
    if (disabledRef.current) return;
    const hold = holds.current[pedal];
    const wasHeld = hold.pointers.size > 0 || hold.keys.size > 0;
    if (kind === "pointer") hold.pointers.add(id as number);
    else hold.keys.add(id as string);
    if (!wasHeld) notify(pedal, true);
  }, [notify]);

  const removeHold = useCallback((pedal: Pedal, kind: "pointer" | "key", id: number | string) => {
    const hold = holds.current[pedal];
    const removed = kind === "pointer"
      ? hold.pointers.delete(id as number)
      : hold.keys.delete(id as string);
    if (removed && !hasHold(pedal)) notify(pedal, false);
  }, [hasHold, notify]);

  const clearAll = useCallback(() => {
    (["gas", "brake"] as const).forEach((pedal) => {
      const hold = holds.current[pedal];
      const wasHeld = hold.pointers.size > 0 || hold.keys.size > 0;
      hold.pointers.clear();
      hold.keys.clear();
      if (wasHeld) notify(pedal, false);
    });
  }, [notify]);

  useEffect(() => {
    if (disabled) clearAll();
  }, [disabled, clearAll]);

  useEffect(() => {
    const handleBlur = () => clearAll();
    const handleVisibility = () => {
      if (document.hidden) clearAll();
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      const key = event.key === " " ? " " : event.key;
      const gasHeld = holds.current.gas.keys.has(key);
      const brakeHeld = holds.current.brake.keys.has(key);
      if (!gasHeld && !brakeHeld) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (gasHeld) removeHold("gas", "key", key);
      if (brakeHeld) removeHold("brake", "key", key);
    };

    window.addEventListener("blur", handleBlur);
    window.addEventListener("keyup", handleKeyUp, true);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("blur", handleBlur);
      window.removeEventListener("keyup", handleKeyUp, true);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [clearAll, removeHold]);

  useEffect(() => () => clearAll(), [clearAll]);

  const onPointerDown = (pedal: Pedal) => (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (disabledRef.current || (event.pointerType === "mouse" && event.button !== 0)) return;
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // The active hold still releases on pointerup/cancel if capture is unavailable.
    }
    addHold(pedal, "pointer", event.pointerId);
  };

  const onPointerRelease = (pedal: Pedal) => (event: ReactPointerEvent<HTMLButtonElement>) => {
    removeHold(pedal, "pointer", event.pointerId);
  };

  const onKeyDown = (pedal: Pedal) => (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat || disabledRef.current) return;
    addHold(pedal, "key", event.key);
  };

  const onKeyUp = (pedal: Pedal) => (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    event.stopPropagation();
    removeHold(pedal, "key", event.key);
  };

  const onButtonBlur = (pedal: Pedal) => () => {
    const keys = Array.from(holds.current[pedal].keys);
    keys.forEach((key) => removeHold(pedal, "key", key));
  };

  const pedalClass = (pedal: Pedal) => {
    const isGas = pedal === "gas";
    const active = pressed[pedal];
    return [
      "pointer-events-auto flex min-h-[68px] min-w-[72px] touch-none select-none flex-col items-center justify-center gap-1 rounded-2xl border px-3 py-2",
      "font-black uppercase leading-none shadow-lg shadow-black/30 transition-[transform,background-color,border-color,box-shadow] duration-100",
      "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-200",
      "disabled:cursor-not-allowed disabled:opacity-45",
      isGas
        ? active
          ? "scale-[0.97] border-yellow-100 bg-yellow-300 text-zinc-950 shadow-[inset_0_2px_8px_rgba(0,0,0,0.22)]"
          : "border-yellow-200/70 bg-yellow-400/85 text-zinc-950 active:bg-yellow-300"
        : active
          ? "scale-[0.97] border-red-100 bg-red-500 text-white shadow-[inset_0_2px_8px_rgba(0,0,0,0.25)]"
          : "border-red-200/70 bg-red-700/85 text-white active:bg-red-600",
    ].join(" ");
  };

  const renderPedal = (pedal: Pedal, label: "Gas" | "Brake") => (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed[pedal]}
      disabled={disabled}
      onPointerDown={onPointerDown(pedal)}
      onPointerUp={onPointerRelease(pedal)}
      onPointerCancel={onPointerRelease(pedal)}
      onLostPointerCapture={onPointerRelease(pedal)}
      onKeyDown={onKeyDown(pedal)}
      onKeyUp={onKeyUp(pedal)}
      onBlur={onButtonBlur(pedal)}
      className={pedalClass(pedal)}
    >
      <span className="text-sm tracking-[0.08em]">{label}</span>
      <span aria-hidden="true" className="font-mono text-[9px] opacity-70">
        {pedal === "gas" ? "ACCEL" : "STOP · REV"}
      </span>
    </button>
  );

  return (
    <div
      role="group"
      aria-label="Driving controls"
      className="pointer-events-none fixed bottom-[calc(env(safe-area-inset-bottom)+0.75rem)] right-[calc(env(safe-area-inset-right)+0.75rem)] z-30 flex flex-col items-end gap-2"
    >
      <div className="rounded-lg bg-black/75 px-3 py-1 text-xs font-bold text-white" aria-live="polite">{reverse ? "REVERSE" : "DRIVE"} · Hold brake to back up</div>
      <div className="pointer-events-none flex items-end gap-2">
        {renderPedal("brake", "Brake")}
        {renderPedal("gas", "Gas")}
      </div>
    </div>
  );
}
