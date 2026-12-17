"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Engine } from "@/lib/game/engine";
import TradePanel from "./TradePanel";

interface Friend { id: number; name: string; online: boolean; district: string }
interface FriendRequest { id: number; playerId: number; name: string }

export default function FriendsList({ token, toast, engine }: {
  token: string;
  toast: (message: string, kind?: "good" | "bad" | "info") => void;
  engine: Engine;
}) {
  const [list, setList] = useState<Friend[] | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [allowInvites, setAllowInvites] = useState<boolean | null>(null);
  const [blocked, setBlocked] = useState<{ id: number; name: string }[]>([]);
  const [incoming, setIncoming] = useState<FriendRequest[]>([]);
  const [outgoing, setOutgoing] = useState<FriendRequest[]>([]);
  const [blockName, setBlockName] = useState("");
  const privacyPending = useRef(false);
  const privacyGeneration = useRef(0);
  const [selectedTarget, setSelectedTarget] = useState<number | null>(null);
  const load = useCallback(async () => {
    if (privacyPending.current) return;
    const generation = privacyGeneration.current;
    try {
      const r = await fetch(`/api/friends?token=${encodeURIComponent(token)}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? "Could not load friends");
      if (generation !== privacyGeneration.current || privacyPending.current) return;
      setList(d.friends);
      setAllowInvites(d.allowInvites);
      setBlocked(d.blocked);
      setIncoming(d.incoming);
      setOutgoing(d.outgoing);
      setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load friends"); }
  }, [token]);
  useEffect(() => {
    // The friends list is an external resource and is refreshed on a timer.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const interval = setInterval(() => void load(), 5000);
    return () => clearInterval(interval);
  }, [load]);
  const change = async (method: "POST" | "DELETE", friendId?: number) => {
    if (busy || privacyPending.current) return;
    privacyPending.current = true;
    privacyGeneration.current++;
    setBusy(true);
    try {
      const r = await fetch("/api/friends", { method, headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, name: name.trim(), friendId }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? "Could not update friends");
      if (method === "POST") {
        toast(d.status === "friends" ? "Already friends" : d.status === "incoming"
          ? "This player already sent you a request. Accept it below."
          : "Friend request pending their approval", "info");
        setName("");
      }
      else {
        toast("Friend removed", "info");
        if (selectedTarget === friendId) setSelectedTarget(null);
      }
    } catch (e) { toast(e instanceof Error ? e.message : "Could not update friends", "bad"); }
    finally { privacyPending.current = false; await load(); setBusy(false); }
  };
  const respond = async (action: "accept" | "decline" | "cancel", requestId: number) => {
    if (busy || privacyPending.current) return;
    privacyPending.current = true;
    setBusy(true);
    privacyGeneration.current++;
    try {
      const r = await fetch("/api/friends", { method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, action, requestId }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? "Could not update request");
      toast(action === "accept" ? "Friend request accepted" : action === "decline"
        ? "Friend request declined" : "Friend request cancelled", "info");
    } catch (e) { toast(e instanceof Error ? e.message : "Could not update request", "bad"); }
    finally { privacyPending.current = false; await load(); setBusy(false); }
  };
  const privacy = async (action: "preferences" | "block" | "unblock", extra: Record<string, unknown>) => {
    if (busy || privacyPending.current) return;
    privacyPending.current = true;
    privacyGeneration.current++;
    if (action === "preferences") setAllowInvites(extra.allowInvites as boolean);
    setBusy(true);
    try {
      const r = await fetch("/api/friends", { method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, action, ...extra }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? "Could not update trade privacy");
      setSelectedTarget(null);
      if (action === "block") setBlockName("");
      toast(action === "block" ? "Player blocked from trading" : action === "unblock" ? "Player unblocked" : "Trade invitation preference saved", "info");
      privacyPending.current = false;
      await load();
    } catch (e) {
      privacyPending.current = false;
      await load();
      toast(e instanceof Error ? e.message : "Could not update trade privacy", "bad");
    }
    finally { privacyPending.current = false; setBusy(false); }
  };
  const sorted = [...(list ?? [])].sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));
  const online = sorted.filter(friend => friend.online && !blocked.some(p => p.id === friend.id));
  return (
    <section aria-label="Friends list" className="space-y-3 text-sm">
      <TradePanel
        engine={engine}
        friends={online.map(({ id, name }) => ({ id, name }))}
        selectedTarget={selectedTarget}
        onSelectTarget={setSelectedTarget}
        onInviteAttempted={() => setSelectedTarget(null)}
        onBlockPlayer={id => privacy("block", { targetId: id })}
        privacyBusy={busy}
      />
      <fieldset disabled={busy || allowInvites === null} className="space-y-2 rounded-xl border border-white/15 p-3">
        <legend className="px-1 font-bold">Trade privacy</legend>
        <label className="flex min-h-11 items-center gap-3">
          <input type="checkbox" checked={allowInvites ?? true}
            onChange={e => void privacy("preferences", { allowInvites: e.target.checked })} />
          Allow trade invitations
        </label>
        <p className="text-xs text-zinc-400">Blocks prevent friend requests and trade invitations, and clear pending friend requests. Blocking ends any trade with that player without moving items. Disabling trade invitations leaves friendships and accepted trades alone.</p>
        <form className="flex gap-2" onSubmit={e => { e.preventDefault(); void privacy("block", { name: blockName.trim() }); }}>
          <input aria-label="Player name to block" value={blockName} onChange={e => setBlockName(e.target.value)} maxLength={16}
            placeholder="Exact player name" className="min-w-0 flex-1 rounded-lg border border-white/20 bg-black/40 px-3 py-2" />
          <button disabled={blockName.trim().length < 3} className="min-h-11 rounded-lg bg-red-300/15 px-3 font-bold text-red-200 disabled:opacity-40">Block player</button>
        </form>
        {blocked.map(p => <div key={p.id} className="flex items-center justify-between gap-2">
          <span className="min-w-0 truncate">{p.name} · blocked</span>
          <button type="button" aria-label={`Unblock ${p.name}`} onClick={() => void privacy("unblock", { targetId: p.id })}
            className="min-h-11 px-3 font-bold text-sky-200">Unblock</button>
        </div>)}
      </fieldset>
      <p className="text-xs text-zinc-400">Friends appear green on the map. Other players are pink; pawn shops are orange.</p>
      <form className="flex gap-2" onSubmit={e => { e.preventDefault(); void change("POST"); }}>
        <input aria-label="Friend player name" value={name} onChange={e => setName(e.target.value)} maxLength={16}
          placeholder="Exact player name" autoComplete="off"
          className="min-w-0 flex-1 rounded-lg border border-white/20 bg-black/40 px-3 py-2 outline-none focus:border-yellow-300" />
        <button disabled={busy || name.trim().length < 3} className="min-h-11 rounded-xl bg-yellow-300 px-3 font-black text-zinc-950 disabled:opacity-40">Send request</button>
      </form>
      <p className="text-xs text-zinc-400">New friends must accept first. Pending requests do not share online status or district.</p>
      <section aria-label="Incoming friend requests" className="space-y-2">
        <h3 className="font-bold">Incoming requests ({incoming.length})</h3>
        {incoming.map(r => <div key={r.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-black/30 p-3">
          <span className="min-w-0 flex-1 break-all">{r.name}</span>
          <button type="button" disabled={busy} aria-label={`Accept ${r.name}`} onClick={() => void respond("accept", r.id)}
            className="min-h-11 rounded-lg bg-green-300/15 px-3 font-bold text-green-200 disabled:opacity-40">Accept</button>
          <button type="button" disabled={busy} aria-label={`Decline ${r.name}`} onClick={() => void respond("decline", r.id)}
            className="min-h-11 px-3 text-red-200 disabled:opacity-40">Decline</button>
        </div>)}
      </section>
      <section aria-label="Outgoing friend requests" className="space-y-2">
        <h3 className="font-bold">Outgoing requests ({outgoing.length})</h3>
        {outgoing.map(r => <div key={r.id} className="flex items-center gap-2 rounded-xl bg-black/30 p-3">
          <span className="min-w-0 flex-1 break-all">{r.name} · Pending approval</span>
          <button type="button" disabled={busy} aria-label={`Cancel request to ${r.name}`} onClick={() => void respond("cancel", r.id)}
            className="min-h-11 shrink-0 px-3 text-red-200 disabled:opacity-40">Cancel</button>
        </div>)}
      </section>
      {error && <p role="alert" className="text-red-300">{error} <button type="button" onClick={() => void load()} className="min-h-11 underline">Retry</button></p>}
      {list === null && !error && <p className="rounded-lg bg-white/5 p-3 text-zinc-300" aria-live="polite">Loading friends…</p>}
      {list && <p className="text-xs text-zinc-400">{online.length} online · {list.length} friends · updates every 5 seconds</p>}
      {list?.length === 0 && <p className="rounded-xl bg-white/5 p-4 text-zinc-400">No friends yet. Send a request by player name, or accept an incoming request.</p>}
      {sorted.map(f => <div key={f.id} className="flex items-center justify-between gap-2 rounded-xl bg-black/30 p-3">
        <div className="min-w-0"><p className="truncate font-bold"><span className={f.online ? "text-green-400" : "text-zinc-500"} aria-hidden="true">●</span> {f.name}</p>
          <p className="text-xs text-zinc-400">{f.online ? `Online · ${f.district}` : "Offline"}</p></div>
        <div className="flex shrink-0 items-center gap-1">
          {f.online && !blocked.some(p => p.id === f.id) && <button type="button" disabled={busy} onClick={() => setSelectedTarget(f.id)}
            className={`min-h-11 rounded-lg px-3 text-xs font-black disabled:opacity-40 ${selectedTarget === f.id ? "bg-sky-300 text-zinc-950" : "bg-sky-300/15 text-sky-100"}`}>
            {selectedTarget === f.id ? "Selected" : "Trade"}
          </button>}
          {!blocked.some(p => p.id === f.id) && <button type="button" disabled={busy} onClick={() => void privacy("block", { targetId: f.id })}
            aria-label={`Block ${f.name}`} className="min-h-11 rounded-lg px-2 text-xs font-bold text-red-200 disabled:opacity-40">Block</button>}
          <button type="button" disabled={busy} onClick={() => void change("DELETE", f.id)} aria-label={`Remove ${f.name}`}
            className="min-h-11 rounded-lg px-2 text-xs font-bold text-red-300 disabled:opacity-40">Remove</button>
        </div>
      </div>)}
    </section>
  );
}
