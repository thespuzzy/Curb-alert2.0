"use client";

import { useCallback, useEffect, useRef } from "react";
import type { PointerEvent as ReactPointerEvent, KeyboardEvent as ReactKeyboardEvent } from "react";

type Axes = { x: number; y: number };

const ZERO: Axes = { x: 0, y: 0 };
const KEY_DIRECTIONS: Record<string, Axes> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

function keyAxes(keys: Set<string>): Axes {
  let x = 0;
  let y = 0;
  keys.forEach((key) => {
    const direction = KEY_DIRECTIONS[key];
    if (direction) {
      x += direction.x;
      y += direction.y;
    }
  });
  const magnitude = Math.hypot(x, y);
  return magnitude ? { x: x / magnitude, y: y / magnitude } : ZERO;
}

export default function CameraJoystick({
  onChange,
  onLook,
  onHoldChange,
  disabled = false,
}: {
  onChange: (input: Axes) => void;
  onLook: (dx: number, dy: number) => void;
  onHoldChange?: (held: boolean) => void;
  disabled?: boolean;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const callbacksRef = useRef({ onChange, onLook, onHoldChange });
  const disabledRef = useRef(disabled);
  useEffect(() => {
    callbacksRef.current = { onChange, onLook, onHoldChange };
    disabledRef.current = disabled;
  }, [onChange, onLook, onHoldChange, disabled]);
  const pointerIdRef = useRef<number | null>(null);
  const lastRef = useRef<Axes | null>(null);
  const keysRef = useRef(new Set<string>());

  const clearAll = useCallback(() => {
    const button = buttonRef.current;
    const pointerId = pointerIdRef.current;
    const wasHeld = pointerId !== null;
    pointerIdRef.current = null;
    lastRef.current = null;
    keysRef.current.clear();
    if (pointerId !== null && button?.hasPointerCapture(pointerId)) {
      try {
        button.releasePointerCapture(pointerId);
      } catch {
        // A browser may already have released capture during cancellation.
      }
    }
    callbacksRef.current.onChange(ZERO);
    if (wasHeld) callbacksRef.current.onHoldChange?.(false);
  }, []);

  useEffect(() => {
    // Release input when a menu opens so the camera cannot keep turning.
    if (disabled) clearAll();
  }, [disabled, clearAll]);

  useEffect(() => {
    const handleBlur = () => clearAll();
    const handleVisibility = () => {
      if (document.hidden) clearAll();
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      if (!keysRef.current.has(event.key)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      keysRef.current.delete(event.key);
      callbacksRef.current.onChange(keyAxes(keysRef.current));
    };

    window.addEventListener("blur", handleBlur);
    window.addEventListener("keyup", handleKeyUp, true);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("blur", handleBlur);
      window.removeEventListener("keyup", handleKeyUp, true);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [clearAll]);

  useEffect(() => () => {
    pointerIdRef.current = null;
    keysRef.current.clear();
    callbacksRef.current.onChange(ZERO);
    callbacksRef.current.onHoldChange?.(false);
  }, []);

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (
      disabledRef.current ||
      pointerIdRef.current !== null ||
      (event.pointerType === "mouse" && event.button !== 0)
    ) return;

    event.preventDefault();
    event.stopPropagation();
    pointerIdRef.current = event.pointerId;
    lastRef.current = { x: event.clientX, y: event.clientY };
    keysRef.current.clear();
    callbacksRef.current.onChange(ZERO);
    callbacksRef.current.onHoldChange?.(true);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is best-effort; supported browsers keep the drag on this control.
    }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (pointerIdRef.current !== event.pointerId || disabledRef.current) return;
    event.preventDefault();
    const last = lastRef.current;
    if (!last) return;
    const dx = event.clientX - last.x;
    const dy = event.clientY - last.y;
    lastRef.current = { x: event.clientX, y: event.clientY };
    if (dx || dy) callbacksRef.current.onLook(dx, dy);
  };

  const onPointerRelease = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (pointerIdRef.current !== event.pointerId) return;
    clearAll();
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (!KEY_DIRECTIONS[event.key]) return;
    event.preventDefault();
    event.stopPropagation();
    if (disabledRef.current || pointerIdRef.current !== null) return;
    if (keysRef.current.has(event.key)) return;
    keysRef.current.add(event.key);
    callbacksRef.current.onChange(keyAxes(keysRef.current));
  };

  const onButtonBlur = () => clearAll();

  return (
      <button
        ref={buttonRef}
        type="button"
        aria-label="Camera joystick"
        title="Touch and drag open space on the right half to look around. Arrow keys also work while focused."
        data-testid="camera-touch-zone"
        disabled={disabled}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerRelease}
        onPointerCancel={onPointerRelease}
        onLostPointerCapture={onPointerRelease}
        onKeyDown={onKeyDown}
        onBlur={onButtonBlur}
        className={[
          "absolute inset-y-0 right-0 z-10 w-1/2 touch-none select-none border-0 bg-transparent p-0",
          "focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-cyan-200/70",
          "disabled:pointer-events-none",
        ].join(" ")}
      >
      </button>
  );
}
