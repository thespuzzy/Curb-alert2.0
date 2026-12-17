"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, Crown, DollarSign, Lock, LogOut, Mail, RefreshCw, Shield, ShieldCheck, Target, UserMinus, UserPlus, Users } from "lucide-react";
import type { Engine } from "@/lib/game/engine";
import { CREW_COLORS, CREW_CREATION_FEE, CREW_EMBLEMS, CREW_PERKS, type Crew, type CrewPerkId, type CrewPolicy, type CrewRole } from "@/lib/game/crews";

type ToastFn = (msg: string, kind?: "good" | "bad" | "info") => void;
type CrewData = { crews: Crew[]; invitations: { crewId: string; crewName: string }[] };
type Confirm = { kind: "leave" | "disband" } | { kind: "kick"; targetId: number; name: string } | null;

const POLL_MS = 8000;
const INVITE_RANGE = 420;
const EMBLEM_LABELS = ["Crown", "Bolt", "Flag", "Wolf", "Blade", "Wheels", "Skull", "Bank", "Snake", "Flame", "Hawk", "Ice"];
const PERK_ICONS: Record<CrewPerkId, typeof Shield> = { respect: Users, chop: DollarSign, convoy: Shield, bounties: Target };
const ROLE_LABEL: Record<CrewRole, string> = { boss: "Boss", enforcer: "Enforcer", hustler: "Hustler", recruit: "Recruit" };
const POLICY_LABEL: Record<CrewPolicy, string> = { open: "Open", invite: "Invite only", closed: "Closed" };

const errMsg = (e: unknown) => (e instanceof Error && e.message ? e.message : "Something went wrong. Try again.");

function Tag({ crew, size = "md" }: { crew: Pick<Crew, "tag" | "color">; size?: "md" | "lg" }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-md border-2 font-mono font-black tracking-wider ${size === "lg" ? "min-w-16 px-2 py-2 text-lg" : "min-w-11 px-1.5 py-0.5 text-[11px]"}`}
      style={{ borderColor: crew.color, color: crew.color, backgroundColor: `${crew.color}1f` }}
    >
      {crew.tag}
    </span>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return <div className="mb-1.5 font-mono text-[10px] font-black uppercase tracking-[0.2em] text-zinc-500">{children}</div>;
}

export default function CrewPanel({ engine, toast, sync }: { engine: Engine; toast: ToastFn; sync: () => Promise<void> }) {
  const [data, setData] = useState<CrewData | null>(null);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [tab, setTab] = useState<"browse" | "create">("browse");
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [deposit, setDeposit] = useState("100");
  const [, setTick] = useState(0);

  const [name, setName] = useState("");
  const [tag, setTag] = useState("");
  const [color, setColor] = useState(CREW_COLORS[0].hex);
  const [emblem, setEmblem] = useState(CREW_EMBLEMS[0]);
  const [motto, setMotto] = useState("");
  const [policy, setPolicy] = useState<CrewPolicy>("open");

  const mounted = useRef(true);
  const syncRef = useRef(sync);
  syncRef.current = sync;
  const toastRef = useRef(toast);
  toastRef.current = toast;

  const load = useCallback(async (quiet = false) => {
    try {
      const d = await engine.saves.crewList();
      if (!mounted.current) return;
      setData(d);
      setLoadError("");
    } catch (e) {
      if (!mounted.current) return;
      if (!quiet) setLoadError(errMsg(e));
    }
  }, [engine]);

  useEffect(() => {
    mounted.current = true;
    void load();
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void load(true);
      setTick((x) => x + 1); // refresh nearby players list
    }, POLL_MS);
    return () => {
      mounted.current = false;
      clearInterval(t);
    };
  }, [load]);

  const act = async (action: string, extra: Record<string, unknown> | undefined, ok: string) => {
    if (busy) return false;
    setBusy(action);
    try {
      const d = await engine.saves.crew(action, extra);
      if (!mounted.current) return true;
      setData(d);
      setLoadError("");
      toastRef.current(ok, "good");
      try {
        await syncRef.current();
      } catch {
        /* state already authoritative from server response */
      }
      return true;
    } catch (e) {
      toastRef.current(errMsg(e), "bad");
      return false;
    } finally {
      if (mounted.current) setBusy(null);
    }
  };

  const myCrew = useMemo(() => data?.crews.find((c) => c.members.some((m) => m.id === engine.myId)) ?? null, [data, engine.myId]);
  const myRole: CrewRole | null = myCrew?.members.find((m) => m.id === engine.myId)?.role ?? null;
  const canManage = myRole === "boss" || myRole === "enforcer";
  const isBoss = myRole === "boss";
  const cash = engine.state.cash;

  // ---------- Loading / error ----------
  if (!data) {
    if (loadError) {
      return (
        <div className="rounded-xl border border-red-400/30 bg-red-500/10 p-4 text-center" role="alert">
          <AlertTriangle className="mx-auto h-6 w-6 text-red-300" />
          <p className="mt-2 text-sm font-bold text-red-200">Couldn&apos;t reach the crew board.</p>
          <p className="mt-1 text-xs text-red-200/70">{loadError}</p>
          <button type="button" data-testid="button-crew-retry" onClick={() => void load()} className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-4 py-2 text-sm font-black active:scale-95">
            <RefreshCw className="h-4 w-4" /> Retry
          </button>
        </div>
      );
    }
    return (
      <div className="space-y-2" aria-busy="true" aria-label="Loading crews">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-16 animate-pulse rounded-xl bg-white/5" />
        ))}
      </div>
    );
  }

  const staleBanner = loadError ? (
    <div className="mb-3 flex items-center justify-between gap-2 rounded-lg border border-orange-400/30 bg-orange-500/10 px-3 py-2 text-xs text-orange-200">
      <span>Connection hiccup. Showing last known crew data.</span>
      <button type="button" data-testid="button-crew-refresh" onClick={() => void load()} className="font-black underline">Retry</button>
    </div>
  ) : null;

  const confirmBox = confirm && (
    <div className="mt-3 rounded-xl border border-red-400/40 bg-red-950/40 p-3" role="alertdialog" aria-label="Confirm crew action">
      <p className="text-sm font-bold text-red-100">
        {confirm.kind === "leave" && "Leave this crew? Your contributions stay with the treasury. Bosses must disband instead."}
        {confirm.kind === "disband" && "Disband the crew for everyone? The treasury and perks are lost. This can't be undone."}
        {confirm.kind === "kick" && `Kick ${confirm.name} from the crew?`}
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" data-testid="button-confirm-cancel" onClick={() => setConfirm(null)} className="rounded-xl bg-white/10 py-2.5 text-sm font-black">Cancel</button>
        <button
          type="button"
          data-testid="button-confirm-ok"
          disabled={!!busy}
          onClick={async () => {
            const c = confirm;
            const ok =
              c.kind === "kick"
                ? await act("kick", { targetId: c.targetId }, `${c.name} was kicked.`)
                : await act(c.kind, undefined, c.kind === "leave" ? "You left the crew." : "Crew disbanded.");
            if (ok) setConfirm(null);
          }}
          className="rounded-xl bg-red-600 py-2.5 text-sm font-black text-white disabled:opacity-50"
        >
          {busy ? "Working" : confirm.kind === "disband" ? "Disband" : confirm.kind === "kick" ? "Kick" : "Leave"}
        </button>
      </div>
    </div>
  );

  // ---------- In a crew ----------
  if (myCrew) {
    const amt = Math.floor(Number(deposit));
    const validAmt = Number.isSafeInteger(amt) && amt > 0 && amt <= cash;
    const memberIds = new Set(myCrew.members.map((m) => m.id));
    const nearby = [...engine.others.values()]
      .filter((o) => !memberIds.has(o.id) && Math.hypot(o.x - engine.x, o.y - engine.y) <= INVITE_RANGE)
      .slice(0, 6);
    const sorted = [...myCrew.members].sort((a, b) => ["boss", "enforcer", "hustler", "recruit"].indexOf(a.role) - ["boss", "enforcer", "hustler", "recruit"].indexOf(b.role) || b.contributed - a.contributed);

    return (
      <div className="space-y-3 text-sm">
        {staleBanner}
        <div className="relative overflow-hidden rounded-2xl border p-4" style={{ borderColor: `${myCrew.color}66`, background: `linear-gradient(135deg, ${myCrew.color}22, transparent 60%)` }}>
          <div className="flex items-start gap-3">
            <Tag crew={myCrew} size="lg" />
            <div className="min-w-0 flex-1">
              <h3 data-testid="text-crew-name" className="truncate text-lg font-black text-white">{myCrew.name}</h3>
              <p className="truncate text-xs italic text-zinc-400">&ldquo;{myCrew.motto}&rdquo;</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5 font-mono text-[10px] font-bold uppercase">
                <span className="rounded bg-black/40 px-1.5 py-0.5 text-yellow-300">LVL {myCrew.level}</span>
                <span className="rounded bg-black/40 px-1.5 py-0.5 text-zinc-300">{myCrew.members.length} members</span>
                <span className="rounded bg-black/40 px-1.5 py-0.5 text-zinc-300">{POLICY_LABEL[myCrew.joinPolicy]}</span>
                <span className="rounded bg-black/40 px-1.5 py-0.5 text-cyan-300">You: {myRole ? ROLE_LABEL[myRole] : ""}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-emerald-400/25 bg-emerald-500/[0.07] p-3">
          <div className="flex items-baseline justify-between">
            <SectionLabel>Treasury</SectionLabel>
            <span data-testid="text-crew-treasury" className="font-mono text-xl font-black text-emerald-300">${myCrew.treasury.toLocaleString()}</span>
          </div>
          <div className="flex gap-2">
            <div className="flex flex-1 items-center rounded-xl bg-black/40 px-3">
              <span className="font-mono text-zinc-500">$</span>
              <input
                data-testid="input-crew-deposit"
                inputMode="numeric"
                value={deposit}
                onChange={(e) => setDeposit(e.target.value.replace(/\D/g, "").slice(0, 7))}
                className="w-full bg-transparent px-1 py-2.5 font-mono font-bold text-white outline-none"
                aria-label="Deposit amount"
              />
            </div>
            <button
              type="button"
              data-testid="button-crew-deposit"
              disabled={!validAmt || !!busy}
              onClick={() => void act("deposit", { amount: amt }, `Deposited $${amt.toLocaleString()} to the treasury.`)}
              className="rounded-xl bg-emerald-400 px-4 text-sm font-black text-zinc-950 active:scale-95 disabled:opacity-40"
            >
              {busy === "deposit" ? "Sending" : "Deposit"}
            </button>
          </div>
          <p className="mt-1.5 font-mono text-[10px] text-zinc-500">Cash on hand ${cash.toLocaleString()}</p>
        </div>

        <div>
          <SectionLabel>Perks {isBoss ? "" : "(Boss buys)"}</SectionLabel>
          <p className="mb-2 text-xs text-zinc-400">Unlocking a perk updates every member’s save. Members already playing may need to reload safely.</p>
          <div className="grid gap-1.5">
            {(Object.keys(CREW_PERKS) as CrewPerkId[]).map((id) => {
              const p = CREW_PERKS[id];
              const owned = myCrew.perks.includes(id);
              const Icon = PERK_ICONS[id];
              return (
                <div key={id} className={`flex items-center gap-3 rounded-xl border p-2.5 ${owned ? "border-yellow-300/40 bg-yellow-300/[0.07]" : "border-white/5 bg-black/30"}`}>
                  <Icon className={`h-5 w-5 shrink-0 ${owned ? "text-yellow-300" : "text-zinc-500"}`} />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-black">{p.name} <span className="text-[10px] font-bold text-cyan-300">{p.bonusText}</span></div>
                    <div className="text-[11px] leading-tight text-zinc-400">{p.desc}</div>
                  </div>
                  {owned ? (
                    <span className="font-mono text-[10px] font-black text-yellow-300">ACTIVE</span>
                  ) : (
                    <button
                      type="button"
                      data-testid={`button-perk-${id}`}
                      disabled={!isBoss || myCrew.treasury < p.cost || !!busy}
                      onClick={() => void act("perk", { perkId: id }, `${p.name} unlocked.`)}
                      className="shrink-0 rounded-lg bg-yellow-300 px-2.5 py-1.5 font-mono text-xs font-black text-zinc-950 disabled:opacity-35"
                    >
                      ${p.cost.toLocaleString()}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div>
          <SectionLabel>Roster</SectionLabel>
          <div className="divide-y divide-white/5 overflow-hidden rounded-xl bg-black/30">
            {sorted.map((m) => {
              const me = m.id === engine.myId;
              return (
                <div key={m.id} data-testid={`row-member-${m.id}`} className="flex items-center gap-2 px-3 py-2">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${m.online ? "bg-emerald-400" : "bg-zinc-600"}`} aria-label={m.online ? "online" : "offline"} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-bold">{m.name}{me && <span className="text-zinc-500"> (you)</span>}</div>
                    <div className="font-mono text-[10px] text-zinc-500">${m.contributed.toLocaleString()} contributed</div>
                  </div>
                  {isBoss && !me && m.role !== "boss" ? (
                    <>
                      <select
                        data-testid={`select-role-${m.id}`}
                        value={m.role}
                        disabled={!!busy}
                        onChange={(e) => void act("role", { targetId: m.id, role: e.target.value }, `${m.name} is now ${ROLE_LABEL[e.target.value as CrewRole]}.`)}
                        className="rounded-lg border border-white/10 bg-zinc-800 px-1.5 py-1 text-xs font-bold"
                        aria-label={`Role for ${m.name}`}
                      >
                        <option value="enforcer">Enforcer</option>
                        <option value="hustler">Hustler</option>
                        <option value="recruit">Recruit</option>
                      </select>
                      <button type="button" data-testid={`button-kick-${m.id}`} aria-label={`Kick ${m.name}`} onClick={() => setConfirm({ kind: "kick", targetId: m.id, name: m.name })} className="rounded-lg bg-red-500/15 p-1.5 text-red-300">
                        <UserMinus className="h-4 w-4" />
                      </button>
                    </>
                  ) : (
                    <span className={`flex items-center gap-1 font-mono text-[10px] font-black uppercase ${m.role === "boss" ? "text-yellow-300" : "text-zinc-400"}`}>
                      {m.role === "boss" && <Crown className="h-3 w-3" />}
                      {ROLE_LABEL[m.role]}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {canManage && (
          <div>
            <SectionLabel>Invite nearby players</SectionLabel>
            {nearby.length === 0 ? (
              <p className="rounded-xl border border-dashed border-white/10 px-3 py-3 text-center text-xs text-zinc-500">Nobody on the block right now. Get close to another player to send an invite.</p>
            ) : (
              <div className="grid gap-1.5">
                {nearby.map((o) => (
                  <div key={o.id} className="flex items-center justify-between gap-2 rounded-xl bg-black/30 px-3 py-2">
                    <span className="truncate text-sm font-bold">{o.name}</span>
                    <button
                      type="button"
                      data-testid={`button-invite-${o.id}`}
                      disabled={!!busy}
                      onClick={() => void act("invite", { targetId: o.id }, `Invite sent to ${o.name}. They have to accept.`)}
                      className="flex items-center gap-1 rounded-lg bg-cyan-300 px-2.5 py-1.5 text-xs font-black text-zinc-950 disabled:opacity-40"
                    >
                      <UserPlus className="h-3.5 w-3.5" /> Invite
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {isBoss && (
          <div>
            <SectionLabel>Join policy</SectionLabel>
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-black/30 p-1">
              {(["open", "invite", "closed"] as CrewPolicy[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  data-testid={`button-policy-${p}`}
                  disabled={!!busy || myCrew.joinPolicy === p}
                  onClick={() => void act("policy", { joinPolicy: p }, `Crew is now ${POLICY_LABEL[p].toLowerCase()}.`)}
                  className={`rounded-lg py-2 text-xs font-black ${myCrew.joinPolicy === p ? "bg-white text-zinc-950 disabled:opacity-100" : "text-zinc-400"}`}
                >
                  {POLICY_LABEL[p]}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button type="button" data-testid="button-crew-leave" onClick={() => setConfirm({ kind: "leave" })} className="flex items-center justify-center gap-1.5 rounded-xl bg-white/10 py-2.5 text-sm font-black">
            <LogOut className="h-4 w-4" /> Leave
          </button>
          {isBoss ? (
            <button type="button" data-testid="button-crew-disband" onClick={() => setConfirm({ kind: "disband" })} className="rounded-xl border border-red-400/40 py-2.5 text-sm font-black text-red-300">
              Disband
            </button>
          ) : (
            <button type="button" data-testid="button-crew-reload" onClick={() => void load()} className="flex items-center justify-center gap-1.5 rounded-xl bg-white/5 py-2.5 text-sm font-bold text-zinc-400">
              <RefreshCw className="h-4 w-4" /> Refresh
            </button>
          )}
        </div>
        {confirmBox}
      </div>
    );
  }

  // ---------- No crew ----------
  const cleanTag = tag.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5);
  const nameOk = name.trim().length >= 3;
  const tagOk = cleanTag.length >= 2;
  const canAfford = cash >= CREW_CREATION_FEE;

  return (
    <div className="space-y-3 text-sm">
      {staleBanner}

      {data.invitations.length > 0 && (
        <div className="rounded-xl border border-cyan-300/40 bg-cyan-500/10 p-3">
          <SectionLabel><span className="flex items-center gap-1.5 text-cyan-300"><Mail className="h-3 w-3" /> Invitations</span></SectionLabel>
          <div className="grid gap-1.5">
            {data.invitations.map((inv) => (
              <div key={inv.crewId} className="flex items-center gap-2 rounded-lg bg-black/40 px-3 py-2">
                <span className="min-w-0 flex-1 truncate font-bold">{inv.crewName}</span>
                <button type="button" data-testid={`button-decline-${inv.crewId}`} disabled={!!busy} onClick={() => void act("decline", { crewId: inv.crewId }, "Invite declined.")} className="rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-bold disabled:opacity-40">Decline</button>
                <button type="button" data-testid={`button-accept-${inv.crewId}`} disabled={!!busy} onClick={() => void act("accept", { crewId: inv.crewId }, `You joined ${inv.crewName}.`)} className="rounded-lg bg-cyan-300 px-2.5 py-1.5 text-xs font-black text-zinc-950 disabled:opacity-40">Accept</button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-1 rounded-xl bg-black/30 p-1">
        {(["browse", "create"] as const).map((t) => (
          <button key={t} type="button" data-testid={`tab-crew-${t}`} onClick={() => setTab(t)} className={`rounded-lg py-2 text-xs font-black uppercase tracking-wider ${tab === t ? "bg-yellow-300 text-zinc-950" : "text-zinc-400"}`}>
            {t === "browse" ? "Find a crew" : "Start a crew"}
          </button>
        ))}
      </div>

      {tab === "browse" &&
        (data.crews.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/15 px-4 py-8 text-center">
            <ShieldCheck className="mx-auto h-8 w-8 text-zinc-600" />
            <p className="mt-2 font-black text-zinc-200">No crews on these streets yet.</p>
            <p className="mt-1 text-xs text-zinc-500">Be the first to put a tag on the wall.</p>
            <button type="button" data-testid="button-crew-empty-create" onClick={() => setTab("create")} className="mt-4 rounded-xl bg-yellow-300 px-4 py-2 text-sm font-black text-zinc-950">Start a crew</button>
          </div>
        ) : (
          <div className="grid gap-2">
            {data.crews.map((c) => (
              <div key={c.id} data-testid={`card-crew-${c.id}`} className="flex items-center gap-3 rounded-xl border border-white/5 bg-black/30 p-3">
                <Tag crew={c} />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-black">{c.name}</div>
                  <div className="font-mono text-[10px] text-zinc-500">LVL {c.level} · {c.members.length} members · Boss {c.leaderName}</div>
                </div>
                {c.joinPolicy === "open" ? (
                  <button type="button" data-testid={`button-join-${c.id}`} disabled={!!busy} onClick={() => void act("join", { crewId: c.id }, `You joined ${c.name}.`)} className="rounded-lg bg-yellow-300 px-3 py-1.5 text-xs font-black text-zinc-950 disabled:opacity-40">
                    {busy === "join" ? "Joining" : "Join"}
                  </button>
                ) : (
                  <span className="flex items-center gap-1 font-mono text-[10px] font-bold uppercase text-zinc-500"><Lock className="h-3 w-3" />{POLICY_LABEL[c.joinPolicy]}</span>
                )}
              </div>
            ))}
          </div>
        ))}

      {tab === "create" && (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!nameOk || !tagOk || !canAfford) return;
            void act("create", { name: name.trim(), tag: cleanTag, color, emblem, motto: motto.trim(), joinPolicy: policy }, `[${cleanTag}] ${name.trim()} is on the map.`);
          }}
        >
          <div className="flex items-center gap-3 rounded-xl bg-black/30 p-3">
            <Tag crew={{ tag: cleanTag || "TAG", color }} size="lg" />
            <div className="min-w-0">
              <div className="truncate font-black">{name.trim() || "Your crew name"}</div>
              <div className="truncate text-xs italic text-zinc-500">{motto.trim() || "Your motto"}</div>
            </div>
          </div>
          <div className="grid grid-cols-[1fr_6rem] gap-2">
            <input data-testid="input-crew-name" value={name} onChange={(e) => setName(e.target.value.slice(0, 24))} placeholder="Crew name" className="rounded-xl bg-black/40 px-3 py-2.5 font-bold outline-none ring-yellow-300/50 focus:ring-2" />
            <input data-testid="input-crew-tag" value={cleanTag} onChange={(e) => setTag(e.target.value)} placeholder="TAG" className="rounded-xl bg-black/40 px-3 py-2.5 font-mono font-black uppercase outline-none ring-yellow-300/50 focus:ring-2" />
          </div>
          <input data-testid="input-crew-motto" value={motto} onChange={(e) => setMotto(e.target.value.slice(0, 60))} placeholder="Motto (optional)" className="w-full rounded-xl bg-black/40 px-3 py-2.5 outline-none ring-yellow-300/50 focus:ring-2" />
          <div>
            <SectionLabel>Color</SectionLabel>
            <div className="flex flex-wrap gap-2">
              {CREW_COLORS.map((c) => (
                <button key={c.hex} type="button" data-testid={`button-color-${c.name}`} aria-label={c.name} onClick={() => setColor(c.hex)} className={`h-8 w-8 rounded-full border-2 ${color === c.hex ? "scale-110 border-white" : "border-transparent"}`} style={{ backgroundColor: c.hex }} />
              ))}
            </div>
          </div>
          <div>
            <SectionLabel>Emblem</SectionLabel>
            <div className="flex flex-wrap gap-1.5">
              {CREW_EMBLEMS.map((em, i) => (
                <button key={em} type="button" data-testid={`button-emblem-${i}`} onClick={() => setEmblem(em)} className={`rounded-lg px-2.5 py-1.5 text-[11px] font-black ${emblem === em ? "bg-white text-zinc-950" : "bg-white/10 text-zinc-300"}`}>
                  {EMBLEM_LABELS[i] ?? `Mark ${i + 1}`}
                </button>
              ))}
            </div>
          </div>
          <div>
            <SectionLabel>Who can join</SectionLabel>
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-black/30 p-1">
              {(["open", "invite", "closed"] as CrewPolicy[]).map((p) => (
                <button key={p} type="button" data-testid={`button-create-policy-${p}`} onClick={() => setPolicy(p)} className={`rounded-lg py-2 text-xs font-black ${policy === p ? "bg-white text-zinc-950" : "text-zinc-400"}`}>{POLICY_LABEL[p]}</button>
              ))}
            </div>
          </div>
          <button type="submit" data-testid="button-crew-create" disabled={!nameOk || !tagOk || !canAfford || !!busy} className="w-full rounded-xl bg-yellow-300 py-3 font-black text-zinc-950 shadow-[0_4px_0_#a16207] active:translate-y-0.5 disabled:opacity-40">
            {busy === "create" ? "Registering" : `Register crew · $${CREW_CREATION_FEE}`}
          </button>
          {!canAfford && <p className="text-center text-xs text-red-300">Need ${(CREW_CREATION_FEE - cash).toLocaleString()} more cash.</p>}
          {(!nameOk || !tagOk) && <p className="text-center text-[11px] text-zinc-500">Name needs 3+ characters, tag 2 to 5 letters or numbers.</p>}
        </form>
      )}
    </div>
  );
}
