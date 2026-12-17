"use client";

/* eslint-disable react-hooks/immutability -- Engine is an imperative simulation, not React state. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Engine } from "@/lib/game/engine";
import type { TradeView, TradeHistoryPage } from "@/lib/game/trading";
import { ITEMS, isFood } from "@/lib/game/types";
import TradeHistory from "@/components/TradeHistory";

export interface TradeFriend {
  id: number;
  name: string;
}

interface TradePanelProps {
  engine: Engine;
  friends: TradeFriend[];
  selectedTarget: number | null;
  onSelectTarget: (id: number | null) => void;
  onInviteAttempted: () => void;
  onBlockPlayer: (id: number) => Promise<void>;
  privacyBusy: boolean;
}

type Offer = Record<string, number>;
type Action = "poll" | "invite" | "accept" | "confirm" | "offer" | "cancel";

const ACTIVE = (trade: TradeView | null) => !!trade && (trade.status === "invited" || trade.status === "negotiating");
const offerKey = (offer: Offer) => JSON.stringify(Object.fromEntries(Object.entries(offer).filter(([, n]) => n > 0).sort(([a], [b]) => a.localeCompare(b))));
const readableError = (error: unknown) => error instanceof Error ? error.message : "Trade request failed. Try again.";

export default function TradePanel({ engine, friends, selectedTarget, onSelectTarget, onInviteAttempted, onBlockPlayer, privacyBusy }: TradePanelProps) {
  const [trade, setTrade] = useState<TradeView | null>(null);
  const [editor, setEditor] = useState<Offer>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const mounted = useRef(false);
  const busyRef = useRef(false);
  const actionPending = useRef(false);
  const requestTail = useRef<Promise<unknown>>(Promise.resolve());
  const tradeRef = useRef<TradeView | null>(null);
  const generation = useRef(0);
  const editorTradeId = useRef<string | null>(null);
  const lastServerMine = useRef("");
  const tradeHold = useRef(false);
  const wasPaused = useRef<boolean | null>(null);

  const enqueue = useCallback(<T,>(work: () => Promise<T>) => {
    const result = requestTail.current.then(work, work);
    requestTail.current = result.then(() => undefined, () => undefined);
    return result;
  }, []);

  const setCurrentTrade = useCallback((next: TradeView | null) => {
    tradeRef.current = next;
    tradeHold.current = !!next && (next.status === "negotiating" || (next.status === "invited" && next.inviter === engine.myId));
    if (!mounted.current) return;
    // Cancelling a reconnect hold may restore the street pause flag; this
    // still-open social panel must keep the simulation paused independently.
    engine.paused = true;
    setTrade(next);
  }, [engine]);

  const runAction = useCallback(async (action: Action, extra?: Record<string, unknown>) => {
    if (actionPending.current || engine.saves.blocked) return null;
    actionPending.current = true;
    generation.current++;
    if (mounted.current) {
      setBusy(true);
      setError("");
      setNotice("");
    }
    try {
      const result = await enqueue(async () => {
        busyRef.current = true;
        try { return await engine.saves.trade(action, extra); }
        finally { busyRef.current = false; }
      });
      setCurrentTrade(result.trade);
      return result.trade;
    } catch (reason) {
      if (mounted.current) setError(readableError(reason));
      return null;
    } finally {
      actionPending.current = false;
      if (mounted.current) setBusy(false);
    }
  }, [engine, enqueue, setCurrentTrade]);

  const poll = useCallback(async () => {
    if (busyRef.current || actionPending.current || engine.saves.blocked) return;
    const requestGeneration = generation.current;
    try {
      const result = await enqueue(async () => {
        if (actionPending.current || !mounted.current) return null;
        busyRef.current = true;
        try { return await engine.saves.trade("poll"); }
        finally { busyRef.current = false; }
      });
      if (!result) return;
      if (mounted.current && generation.current === requestGeneration) {
        setCurrentTrade(result.trade);
      }
    } catch (reason) {
      if (mounted.current && generation.current === requestGeneration) setError(readableError(reason));
    }
  }, [engine, enqueue, setCurrentTrade]);

  useEffect(() => {
    mounted.current = true;
    // Poll synchronizes the UI with the remote trade state asynchronously.
    void poll();
    const timer = window.setInterval(() => void poll(), 3000);
    return () => {
      mounted.current = false;
      window.clearInterval(timer);
      void requestTail.current.then(async () => {
        // Read after the in-flight invite/accept finishes, not before it.
        // StrictMode's setup replay must not cancel a freshly remounted panel.
        if (mounted.current) return;
        const known = tradeRef.current;
        const hasSafetyHold = !!known && (known.status === "negotiating" || (known.status === "invited" && known.inviter === engine.myId));
        if (hasSafetyHold && known?.id) await engine.saves.trade("cancel", { id: known.id });
        if (!mounted.current && !engine.saves.blocked && !engine.saves.tradeHeld) engine.paused = wasPaused.current ?? false;
      }).catch(() => {
        // Keep gameplay paused if cancellation cannot be verified; server expiry is the fallback.
      });
    };
  // The engine is stable for the lifetime of the mounted panel.
  // requestTail is intentionally captured through its ref for serialized cleanup.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep simulation and input frozen while social/trade actions are visible.
  useEffect(() => {
    wasPaused.current = engine.saves.pausedBeforeTrade;
    engine.paused = true;
    return () => {
      if (!tradeHold.current && !engine.saves.blocked) engine.paused = wasPaused.current ?? false;
    };
  }, [engine]);

  useEffect(() => {
    if (!trade) {
      editorTradeId.current = null;
      lastServerMine.current = "";
      // Clear editor state when no trade remains.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setEditor({});
      return;
    }
    const incomingMine = offerKey(trade.mine);
    if (editorTradeId.current !== trade.id) {
      editorTradeId.current = trade.id;
      lastServerMine.current = incomingMine;
      // Initialize the editor from the selected server trade.
      setEditor({ ...trade.mine });
    } else if (incomingMine !== lastServerMine.current) {
      // A server-side offer update should become the new editor baseline.
      lastServerMine.current = incomingMine;
      setEditor({ ...trade.mine });
    }
  }, [trade]);

  const inventory = useMemo(() => Object.entries(engine.state.inventory)
    .filter(([key, quantity]) => quantity > 0 && ITEMS[key] && !isFood(key))
    .sort(([a], [b]) => ITEMS[a].name.localeCompare(ITEMS[b].name)), [engine.state.inventory]);
  const dirty = !!trade && offerKey(editor) !== offerKey(trade.mine);
  const incoming = !!trade && trade.inviter !== engine.myId;
  const allEmpty = !!trade && Object.values(trade.mine).every(n => n <= 0) && Object.values(trade.theirs).every(n => n <= 0);
  const otherName = trade?.peerName ?? friends.find(f => f.id === selectedTarget)?.name ?? "player";

  const setQuantity = (key: string, raw: string) => {
    const max = engine.state.inventory[key] ?? 0;
    const amount = raw === "" ? 0 : Math.min(max, Math.max(0, Math.floor(Number(raw) || 0)));
    setEditor(previous => {
      const next = { ...previous };
      if (amount > 0) next[key] = amount;
      else delete next[key];
      return next;
    });
  };

  const invite = async () => {
    const targetId = selectedTarget;
    if (targetId === null) return;
    const result = await runAction("invite", { targetId });
    onInviteAttempted();
    if (result) setNotice(`Trade invite sent to ${friends.find(f => f.id === targetId)?.name ?? "player"}.`);
  };

  const accept = async () => {
    if (!trade) return;
    await runAction("accept", { id: trade.id, revision: trade.revision });
  };

  const cancel = async () => {
    if (!trade) return;
    const result = await runAction("cancel", { id: trade.id });
    if (result?.status === "cancelled" || !result) {
      if (result) setNotice("Trade ended.");
    }
  };

  const saveOffer = async () => {
    if (!trade) return;
    const offer = Object.fromEntries(Object.entries(editor).filter(([key, amount]) =>
      amount > 0 && !!ITEMS[key] && !isFood(key) && amount <= (engine.state.inventory[key] ?? 0)));
    const updated = await runAction("offer", { id: trade.id, revision: trade.revision, offer });
    if (updated) setNotice("Offer saved. Both players need to confirm again.");
  };

  const confirm = async () => {
    if (!trade) return;
    const updated = await runAction("confirm", { id: trade.id, revision: trade.revision });
    if (updated?.status === "completed") setNotice("Trade complete. Reload to continue from the verified save.");
  };

  const loadTradeHistory = useCallback((before?: string): Promise<TradeHistoryPage> => {
    return engine.saves.tradeHistory(before);
  }, [engine]);

  return (
    <section aria-label="Player trading" className="mb-3 space-y-3 rounded-xl border border-sky-300/30 bg-sky-950/30 p-3 text-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-black text-sky-200">Item trade</h3>
          <p className="mt-1 text-xs leading-relaxed text-zinc-300">
            Only carried, non-food items can be traded. Both players must confirm the exact offers. Any offer change resets confirmations.
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          <span className="rounded-full border border-sky-200/20 bg-black/30 px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-sky-100">
            {engine.saves.blocked ? "Reload required" : busy ? "Working" : ACTIVE(trade) ? "Trade active" : "Ready"}
          </span>
          <button type="button" aria-expanded={historyOpen} aria-controls="trade-history"
            onClick={() => setHistoryOpen(open => !open)}
            className="min-h-11 rounded-lg border border-sky-200/30 bg-sky-100/10 px-3 text-xs font-bold text-sky-100 transition-colors hover:bg-sky-100/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-200">
            {historyOpen ? "Close history" : "Trade history"}
          </button>
        </div>
      </div>

      {error && <p role="alert" className="rounded-lg border border-red-300/30 bg-red-950/40 p-2 text-xs text-red-200">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-green-300/20 bg-green-950/30 p-2 text-xs text-green-200">{notice}</p>}

      {!ACTIVE(trade) && !engine.saves.blocked && (
        <div className="flex flex-col gap-2 sm:flex-row">
          <label className="sr-only" htmlFor="trade-target">Choose an online friend</label>
          <select id="trade-target" value={selectedTarget ?? ""} onChange={event => onSelectTarget(event.target.value ? Number(event.target.value) : null)}
            className="min-h-11 min-w-0 flex-1 rounded-lg border border-white/20 bg-zinc-950 px-3 text-white outline-none focus:border-sky-300">
            <option value="">Choose an online friend</option>
            {friends.map(friend => <option key={friend.id} value={friend.id}>{friend.name}</option>)}
          </select>
          <button type="button" onClick={() => void invite()} disabled={busy || selectedTarget === null || !friends.some(f => f.id === selectedTarget)}
            className="min-h-11 rounded-lg bg-sky-300 px-4 font-black text-zinc-950 disabled:opacity-40">
            {busy ? "Sending…" : "Invite to trade"}
          </button>
        </div>
      )}

      {engine.saves.blocked && <p className="text-xs font-semibold text-amber-200">Trading is paused because this save needs a reload. Your verified progress is protected.</p>}

      {trade?.status === "invited" && (
        <div className="rounded-lg border border-amber-200/25 bg-amber-950/30 p-3">
          <p className="font-bold text-amber-100">
            {incoming ? `${trade.peerName} invited you to trade.` : `Invite sent to ${trade.peerName}.`}
          </p>
          {incoming ? (
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" onClick={() => void accept()} disabled={busy} className="min-h-11 rounded-lg bg-green-400 px-4 font-black text-zinc-950 disabled:opacity-40">{busy ? "Working…" : "Accept"}</button>
              <button type="button" onClick={() => void cancel()} disabled={busy} className="min-h-11 rounded-lg bg-white/10 px-4 font-bold disabled:opacity-40">Decline</button>
              <button type="button" onClick={() => void onBlockPlayer(trade.peerId).then(poll)} disabled={busy || privacyBusy}
                className="min-h-11 rounded-lg bg-red-300/15 px-4 font-bold text-red-200 disabled:opacity-40">Block player</button>
            </div>
          ) : (
            <button type="button" onClick={() => void cancel()} disabled={busy} className="mt-2 min-h-11 rounded-lg bg-white/10 px-4 font-bold disabled:opacity-40">{busy ? "Working…" : "Cancel invite"}</button>
          )}
        </div>
      )}

      {trade?.status === "negotiating" && (
        <div className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-lg border border-sky-200/20 bg-black/25 p-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-black text-sky-100">Your offer</h4>
                <span className={`text-[11px] font-bold ${trade.myConfirmed ? "text-green-300" : "text-amber-200"}`}>{trade.myConfirmed ? "Confirmed" : "Not confirmed"}</span>
              </div>
              <div className="mt-2 space-y-2">
                {inventory.length === 0 ? <p className="text-xs text-zinc-400">No eligible items in your carried inventory.</p> : inventory.map(([key, quantity]) => (
                  <label key={key} className="flex min-h-11 items-center justify-between gap-2 rounded-md bg-white/5 px-2">
                    <span className="min-w-0 truncate text-xs font-semibold">{ITEMS[key].name} <span className="text-zinc-400">· {quantity} carried</span></span>
                    <input type="number" inputMode="numeric" min={0} max={quantity} step={1} value={editor[key] ?? 0}
                      aria-label={`Offer ${ITEMS[key].name}, maximum ${quantity}`}
                      onChange={event => setQuantity(key, event.target.value)}
                      className="h-10 w-20 rounded-md border border-white/20 bg-zinc-950 px-2 text-right text-white outline-none focus:border-sky-300" />
                  </label>
                ))}
              </div>
              <button type="button" onClick={() => void saveOffer()} disabled={busy || !dirty}
                className="mt-3 min-h-11 w-full rounded-lg bg-sky-300 px-3 font-black text-zinc-950 disabled:opacity-40">
                {busy ? "Saving…" : dirty ? "Save offer" : "Offer saved"}
              </button>
              {dirty && <p className="mt-1 text-xs text-amber-200">Unsaved edits. Save to publish your offer and reset confirmations.</p>}
            </div>
            <div className="rounded-lg border border-violet-200/20 bg-black/25 p-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-black text-violet-100">{otherName}&apos;s offer</h4>
                <span className={`text-[11px] font-bold ${trade.peerConfirmed ? "text-green-300" : "text-amber-200"}`}>{trade.peerConfirmed ? "Confirmed" : "Not confirmed"}</span>
              </div>
              <OfferList offer={trade.theirs} />
            </div>
          </div>
          <div className="rounded-lg border border-amber-200/20 bg-amber-950/25 p-3">
            <p className="text-xs leading-relaxed text-amber-100">Check both offers carefully. Items transfer only after both players confirm this revision. Empty offers are valid gifts.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" onClick={() => void confirm()} disabled={busy || dirty || trade.myConfirmed || allEmpty || engine.saves.blocked}
                className="min-h-11 flex-1 rounded-lg bg-green-400 px-4 font-black text-zinc-950 disabled:opacity-40">
                {busy ? "Working…" : trade.myConfirmed ? "You confirmed" : "Confirm this offer"}
              </button>
              <button type="button" onClick={() => void cancel()} disabled={busy} className="min-h-11 rounded-lg bg-white/10 px-4 font-bold disabled:opacity-40">
                Cancel trade
              </button>
            </div>
            {allEmpty && <p className="mt-2 text-xs text-amber-200">Add at least one item before either player can confirm.</p>}
            {dirty && <p className="mt-2 text-xs text-amber-200">Save your edits before confirming.</p>}
          </div>
        </div>
      )}

      {trade?.status === "completed" && (
        <div role="status" className="rounded-lg border border-green-300/30 bg-green-950/30 p-3">
          <p className="font-bold text-green-200">Trade completed and verified.</p>
          <p className="mt-1 text-xs text-green-100">{engine.saves.blocked ? "Reload to continue from the updated save." : "Your inventory includes this completed trade."}</p>
        </div>
      )}
      {trade?.status === "cancelled" && (
        <div role="status" className="rounded-lg border border-white/15 bg-black/25 p-3">
          <p className="font-bold text-zinc-200">Trade cancelled.</p>
          {trade.reason && <p className="mt-1 text-xs text-zinc-400">{trade.reason}</p>}
        </div>
      )}
      <div id="trade-history">
        {historyOpen && <TradeHistory id="trade-history-content" loadPage={loadTradeHistory} />}
      </div>
    </section>
  );
}

function OfferList({ offer }: { offer: Offer }) {
  const entries = Object.entries(offer).filter(([key, amount]) => amount > 0 && ITEMS[key] && !isFood(key)).sort(([a], [b]) => ITEMS[a].name.localeCompare(ITEMS[b].name));
  return entries.length === 0
    ? <p className="mt-2 text-xs text-zinc-400">No items offered yet.</p>
    : <ul className="mt-2 space-y-1">{entries.map(([key, amount]) => <li key={key} className="flex justify-between gap-2 rounded-md bg-white/5 px-2 py-1.5 text-xs"><span>{ITEMS[key].name}</span><strong className="text-white">×{amount}</strong></li>)}</ul>;
}
