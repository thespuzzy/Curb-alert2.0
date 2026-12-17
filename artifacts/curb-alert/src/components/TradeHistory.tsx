"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ITEMS } from "@/lib/game/types";
import type { TradeReceipt, TradeHistoryPage } from "@/lib/game/trading";

interface TradeHistoryProps {
  id: string;
  loadPage: (before?: string) => Promise<TradeHistoryPage>;
}

function uniqueReceipts(receipts: TradeReceipt[]) {
  const seen = new Set<string>();
  return receipts.filter(receipt => {
    if (seen.has(receipt.id)) return false;
    seen.add(receipt.id);
    return true;
  });
}

function itemName(key: string) {
  return ITEMS[key]?.name ?? key;
}

function ReceiptSide({ label, items, emptyLabel }: { label: string; items: Record<string, number>; emptyLabel: string }) {
  const entries = Object.entries(items)
    .filter(([, quantity]) => Number.isFinite(quantity) && quantity > 0)
    .sort(([a], [b]) => itemName(a).localeCompare(itemName(b)));

  return (
    <div className="min-w-0 rounded-lg border border-white/10 bg-black/20 p-3">
      <h5 className="text-[11px] font-black uppercase tracking-[0.12em] text-sky-100">{label}</h5>
      {entries.length === 0 ? (
        <p className="mt-2 text-xs leading-relaxed text-zinc-400">{emptyLabel}</p>
      ) : (
        <ul className="mt-2 space-y-1.5">
          {entries.map(([key, quantity]) => (
            <li key={key} className="flex min-w-0 items-start justify-between gap-3 text-xs leading-relaxed">
              <span className="min-w-0 break-words text-zinc-200">{itemName(key)}</span>
              <strong className="shrink-0 tabular-nums text-white">×{quantity}</strong>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ReceiptSkeleton() {
  return (
    <div aria-hidden="true" className="animate-pulse rounded-xl border border-white/10 bg-black/20 p-3">
      <div className="h-4 w-36 rounded bg-white/10" />
      <div className="mt-2 h-3 w-28 rounded bg-white/5" />
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <div className="h-16 rounded-lg bg-white/5" />
        <div className="h-16 rounded-lg bg-white/5" />
      </div>
    </div>
  );
}

export default function TradeHistory({ id, loadPage }: TradeHistoryProps) {
  const [receipts, setReceipts] = useState<TradeReceipt[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState("");
  const [olderError, setOlderError] = useState("");
  const requestId = useRef(0);
  const busy = useRef(false);

  const refresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    const currentRequest = ++requestId.current;
    setLoading(true);
    setError("");
    setOlderError("");
    try {
      const page = await loadPage();
      if (requestId.current !== currentRequest) return;
      setReceipts(uniqueReceipts(page.receipts));
      setNextCursor(page.nextCursor);
    } catch (reason) {
      if (requestId.current === currentRequest) {
        setError(reason instanceof Error ? reason.message : "Could not load trade history.");
      }
    } finally {
      if (requestId.current === currentRequest) {
        setLoading(false);
        busy.current = false;
      }
    }
  }, [loadPage]);

  const invalidateRequests = useCallback(() => {
    requestId.current++;
    busy.current = false;
  }, []);

  useEffect(() => {
    let cancelled = false;
    // Defer the initial fetch so StrictMode's discarded setup cannot publish
    // loading state or race the request from its replacement.
    queueMicrotask(() => { if (!cancelled) void refresh(); });
    return () => { cancelled = true; invalidateRequests(); };
  }, [refresh, invalidateRequests]);

  const loadOlder = async () => {
    if (!nextCursor || busy.current) return;
    busy.current = true;
    const currentRequest = ++requestId.current;
    setLoadingOlder(true);
    setOlderError("");
    try {
      const page = await loadPage(nextCursor);
      if (requestId.current !== currentRequest) return;
      setReceipts(previous => uniqueReceipts([...previous, ...page.receipts]));
      setNextCursor(page.nextCursor);
    } catch (reason) {
      if (requestId.current === currentRequest) setOlderError(reason instanceof Error ? reason.message : "Could not load older trades.");
    } finally {
      if (requestId.current === currentRequest) {
        setLoadingOlder(false);
        busy.current = false;
      }
    }
  };

  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="space-y-3 rounded-xl border border-sky-200/15 bg-slate-950/35 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 id={`${id}-heading`} className="font-black text-sky-100">Completed trades</h4>
          <p className="mt-1 text-xs leading-relaxed text-zinc-400">Private receipts for your completed exchanges.</p>
        </div>
        <button type="button" onClick={() => void refresh()} disabled={loading || loadingOlder}
          className="min-h-11 rounded-lg border border-white/15 px-3 text-xs font-bold text-zinc-200 hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-200 disabled:opacity-50">
          Refresh
        </button>
      </div>

      {error ? (
        <div role="alert" className="rounded-lg border border-red-200/25 bg-red-950/30 p-3">
          <p className="text-xs leading-relaxed text-red-100">{error}</p>
          <button type="button" onClick={() => void refresh()} disabled={loading}
            className="mt-2 min-h-11 rounded-lg bg-red-100/10 px-3 text-xs font-bold text-red-100 hover:bg-red-100/15 disabled:opacity-50">
            Try again
          </button>
        </div>
      ) : loading ? (
        <div aria-label="Loading completed trades" className="space-y-2">
          <ReceiptSkeleton />
          <ReceiptSkeleton />
        </div>
      ) : receipts.length === 0 ? (
        <div className="rounded-lg border border-dashed border-sky-100/20 bg-black/15 px-4 py-5 text-center">
          <p className="font-bold text-zinc-200">No completed trades yet</p>
          <p className="mt-1 text-xs leading-relaxed text-zinc-400">When you finish an exchange, its receipt will stay here even after the active trade changes.</p>
        </div>
      ) : (
        <>
          <ol aria-label="Completed trade receipts" className="space-y-2">
            {receipts.map(receipt => (
              <li key={receipt.id} className="rounded-xl border border-sky-100/10 bg-slate-900/55 p-3">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
                  <h5 className="break-words font-black text-zinc-100">Trade with {receipt.peerName}</h5>
                  <time className="text-[11px] leading-relaxed text-zinc-400" dateTime={
                    Number.isFinite(new Date(receipt.completedAt).getTime()) ? new Date(receipt.completedAt).toISOString() : undefined
                  }>
                    {Number.isFinite(new Date(receipt.completedAt).getTime()) ? new Date(receipt.completedAt).toLocaleString() : "Completion time unavailable"}
                  </time>
                </div>
                <div className="mt-3 grid min-w-0 gap-2 sm:grid-cols-2">
                  <ReceiptSide label="You sent" items={receipt.sent} emptyLabel="Nothing sent — this was a gift to you." />
                  <ReceiptSide label="You received" items={receipt.received} emptyLabel="Nothing received — this was a gift from you." />
                </div>
              </li>
            ))}
          </ol>
          {olderError && <p role="alert" className="rounded-lg border border-red-200/25 bg-red-950/30 p-2 text-xs text-red-100">{olderError}</p>}
          {nextCursor && (
            <button type="button" onClick={() => void loadOlder()} disabled={loadingOlder}
              className="min-h-11 w-full rounded-lg border border-sky-100/20 bg-sky-100/5 px-4 font-bold text-sky-100 hover:bg-sky-100/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-200 disabled:opacity-50">
              {loadingOlder ? "Loading older receipts…" : olderError ? "Try loading older receipts again" : "Load older receipts"}
            </button>
          )}
          <p className="sr-only" aria-live="polite">{loadingOlder ? "Loading older receipts." : `${receipts.length} completed trade receipts loaded.`}</p>
        </>
      )}
    </section>
  );
}
