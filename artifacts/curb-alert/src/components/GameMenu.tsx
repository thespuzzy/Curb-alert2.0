"use client";

import { useEffect, useId, useRef } from "react";

export interface GameMenuItem {
  id: string;
  label: string;
  detail?: string;
  onSelect: () => void;
}

export default function GameMenu({
  open,
  onOpenChange,
  items,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: Array<GameMenuItem>;
}) {
  const titleId = useId();
  const dialogId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const onOpenChangeRef = useRef(onOpenChange);
  const itemsRef = useRef(items);

  useEffect(() => {
    onOpenChangeRef.current = onOpenChange;
    itemsRef.current = items;
  }, [onOpenChange, items]);

  useEffect(() => {
    if (!open) return;

    const trigger = triggerRef.current;
    closeRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onOpenChangeRef.current(false);
        return;
      }
      if (event.key !== "Tab") return;

      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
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
      if (trigger?.isConnected) trigger.focus();
    };
  }, [open]);

  const selectItem = (id: string) => {
    const item = itemsRef.current.find((entry) => entry.id === id);
    if (!item) return;
    onOpenChangeRef.current(false);
    item.onSelect();
  };

  return (
    <>
      <div className="pointer-events-none absolute right-[calc(0.5rem+env(safe-area-inset-right))] top-[calc(0.5rem+env(safe-area-inset-top))] z-30">
        <button
          ref={triggerRef}
          type="button"
          onClick={() => onOpenChangeRef.current(true)}
          aria-label="Menu"
          aria-expanded={open}
          aria-controls={dialogId}
          className="pointer-events-auto flex h-11 w-11 min-h-11 min-w-11 items-center justify-center rounded-full border border-white/25 bg-black/75 text-white shadow-lg shadow-black/40 backdrop-blur-sm transition-colors hover:bg-zinc-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300 active:scale-[0.98]"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="h-6 w-6">
            <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      {open && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center overflow-y-auto bg-black/75 backdrop-blur-sm [padding-bottom:calc(0.5rem+env(safe-area-inset-bottom))] [padding-left:calc(0.5rem+env(safe-area-inset-left))] [padding-right:calc(0.5rem+env(safe-area-inset-right))] [padding-top:calc(0.5rem+env(safe-area-inset-top))]"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) onOpenChangeRef.current(false);
          }}
        >
          <div
            ref={dialogRef}
            id={dialogId}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            className="my-auto flex w-full max-w-sm flex-col overflow-hidden rounded-2xl border border-yellow-300/35 bg-zinc-950/95 text-zinc-100 shadow-2xl shadow-black/60 [max-height:calc(100dvh-1rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))]"
          >
            <header className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
              <div>
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-yellow-300">Curb Alert</p>
                <h2 id={titleId} className="mt-0.5 text-lg font-black uppercase tracking-wide">Game menu</h2>
              </div>
              <button
                ref={closeRef}
                type="button"
                onClick={() => onOpenChangeRef.current(false)}
                aria-label="Close game menu"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-xl font-bold text-zinc-200 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-cyan-300"
              >
                <span aria-hidden="true">×</span>
              </button>
            </header>

            <nav aria-label="Game navigation" className="min-h-0 overflow-y-auto overscroll-contain p-2.5">
              <ul className="space-y-1.5">
                {items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => selectItem(item.id)}
                      className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.045] px-3 py-2.5 text-left transition-colors hover:border-yellow-300/35 hover:bg-yellow-300/[0.08] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-cyan-300 active:bg-yellow-300/15"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-bold text-zinc-100">{item.label}</span>
                        {item.detail && <span className="mt-0.5 block text-xs leading-snug text-zinc-400">{item.detail}</span>}
                      </span>
                      <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-4 w-4 shrink-0 text-yellow-300">
                        <path d="M7.5 4.5 13 10l-5.5 5.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
          </div>
        </div>
      )}
    </>
  );
}
