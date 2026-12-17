"use client";

import { useEffect, useRef, useState } from "react";
import Game, { type Session } from "./Game";
import InstallApp from "./InstallApp";
import CharacterCreator from "./CharacterCreator";
import CharacterPreview from "./CharacterPreview";
import Tutorial from "./Tutorial";
import { tutorialRequired } from "@/lib/game/tutorial";
import { defaultLook, randomLook, type Look } from "@/lib/game/look";
import { GameplayCompatibilityError, requireReplayVersion, RUNTIME_VERSION, incompatibleRuntime } from "@/lib/game/replay-version";
import GameAudioProvider, { useGameAudio } from "./GameAudioProvider";

type Screen = "loading" | "welcome" | "auth" | "create" | "firstLook" | "tutorial" | "game" | "refresh" | "connection";

class SessionRejected extends Error {}

async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (d.code === "CLIENT_REFRESH_REQUIRED" || d.code === "SAVE_RUNTIME_INCOMPATIBLE") {
    throw new GameplayCompatibilityError(d.code, d.error);
  }
  if (!r.ok) {
    const message = (d as { error?: string }).error ?? "Something went wrong";
    if (r.status === 401) throw new SessionRejected(message);
    throw new Error(message);
  }
  if (["/api/join", "/api/auth/login", "/api/auth/register"].includes(url)) {
    requireReplayVersion(d.simulation?.replayVersion);
    if (d.simulation?.runtimeVersion !== RUNTIME_VERSION) incompatibleRuntime();
  }
  return d as T;
}

export default function GameApp() {
  return <GameAudioProvider><GameScreens /></GameAudioProvider>;
}

function GameScreens() {
  const { sound, setInGame } = useGameAudio();
  const [screen, setScreen] = useState<Screen>("loading");
  const [session, setSession] = useState<Session | null>(null);
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const advancingTutorial = useRef(false);
  const [draftLook] = useState<Look>(() => (typeof window === "undefined" ? defaultLook() : randomLook()));

  useEffect(() => {
    setInGame(screen === "game");
    sound.current?.setMenu(screen !== "game");
  }, [screen, sound, setInGame]);

  useEffect(() => {
    let cancelled = false;
    const token = localStorage.getItem("tweaker_token");
    if (!token) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setScreen("auth");
      return;
    }
    post<Session>("/api/join", { token })
      .then((s) => {
        if (cancelled) return;
        setSession(s);
        setScreen("welcome");
      })
      .catch((e) => {
        if (cancelled) return;
        if (e instanceof GameplayCompatibilityError) {
          // Never delete the only device credential for an incompatible save.
          setError(e.message);
          setScreen("refresh");
          return;
        }
        if (e instanceof SessionRejected) {
          localStorage.removeItem("tweaker_token");
          setScreen("auth");
        } else {
          setError("Unable to reconnect to the game service. Your sign-in has been kept. Check your connection and try again.");
          setScreen("connection");
        }
      });
    return () => { cancelled = true; };
  }, []);

  const startGame = (s: Session) => {
    localStorage.setItem("tweaker_token", s.token);
    setSession(s);
    setScreen(!s.hasLook ? "firstLook" : tutorialRequired(s.tutorialStep) ? "tutorial" : "game");
  };

  const login = async () => {
    setError("");
    if (!name.trim() || !password) return setError("Enter your street name and password");
    setBusy(true);
    try {
      startGame(await post<Session>("/api/auth/login", { name, password }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Login failed");
    } finally {
      setBusy(false);
    }
  };

  const toCreator = () => {
    setError("");
    const n = name.trim();
    if (n.length < 3 || n.length > 16 || /[^\w\- ]/.test(n)) return setError("Street name must be 3–16 letters, numbers, spaces or dashes");
    if (password.length < 6) return setError("Password must be at least 6 characters");
    if (password !== confirm) return setError("Passwords don't match");
    setScreen("create");
  };

  const register = async (look: Look) => {
    setError("");
    setBusy(true);
    try {
      startGame(await post<Session>("/api/auth/register", { name, password, look }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't create account");
    } finally {
      setBusy(false);
    }
  };

  const logout = () => {
    localStorage.removeItem("tweaker_token");
    setSession(null);
    setPassword("");
    setConfirm("");
    setMode("login");
    setScreen("auth");
  };

  if (screen === "refresh" || screen === "connection") {
    return (
      <main className="fixed inset-0 flex items-center justify-center bg-zinc-950 p-6 text-white">
        <div className="max-w-md space-y-4" role="alert">
          <h1 className="text-xl font-bold">{screen === "connection" ? "Connection interrupted" : "Game update required"}</h1>
          <p>{error}</p>
          <button className="rounded-xl bg-yellow-300 px-5 py-3 font-bold text-black"
            onClick={() => window.location.reload()}>{screen === "connection" ? "Try again" : "Refresh game"}</button>
        </div>
      </main>
    );
  }

  if (screen === "game" && session?.hasPassword) {
    return <Game session={session} onLogout={logout} onSessionChange={(s) => setSession(s)} />;
  }

  if (session && !session.hasPassword) {
    return <main className="fixed inset-0 flex items-center justify-center bg-zinc-950 p-6 text-white">
      <form className="w-full max-w-sm space-y-4" onSubmit={async event => {
        event.preventDefault();
        if (password.length < 6) return setError("Use at least six characters.");
        if (password !== confirm) return setError("Passwords don't match.");
        setBusy(true); setError("");
        try {
          await post("/api/profile", { token: session.token, password });
          setSession({ ...session, hasPassword: true });
          setPassword(""); setConfirm("");
        } catch (e) { setError(e instanceof Error ? e.message : "Could not secure this account."); }
        finally { setBusy(false); }
      }}>
        <h1 className="text-2xl font-black text-yellow-300">Secure your character</h1>
        <p>{session.name}, set a password to keep your existing character and continue. Guest play is no longer available.</p>
        <label className="block">New password<input className="mt-1 w-full rounded-lg bg-zinc-800 p-3" aria-label="New password" autoComplete="new-password" type="password" minLength={6} maxLength={100} required value={password} onChange={e => setPassword(e.target.value)} /></label>
        <label className="block">Confirm password<input className="mt-1 w-full rounded-lg bg-zinc-800 p-3" aria-label="Confirm password" autoComplete="new-password" type="password" required value={confirm} onChange={e => setConfirm(e.target.value)} /></label>
        {error && <p role="alert" className="text-red-300">{error}</p>}
        <button disabled={busy} className="min-h-12 w-full rounded-xl bg-yellow-300 p-3 font-bold text-black disabled:opacity-50">{busy ? "Saving…" : "Set password and continue"}</button>
        <button type="button" disabled={busy} onClick={() => {
          if (window.confirm("Signing out before setting a password can make this character inaccessible. Sign out anyway?")) logout();
        }} className="min-h-11 w-full text-zinc-300">Use a different account</button>
      </form>
    </main>;
  }

  if (screen === "tutorial" && session) {
    return <Tutorial step={session.tutorialStep ?? 0} busy={busy} error={error} onAdvance={async () => {
      if (advancingTutorial.current) return;
      advancingTutorial.current = true;
      setBusy(true);
      setError("");
      try {
        const result = await post<{ step: number }>("/api/tutorial", { token: session.token, step: session.tutorialStep });
        const updated = { ...session, tutorialStep: result.step };
        setSession(updated);
        if (!tutorialRequired(result.step)) setScreen("game");
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not save tutorial progress. Try again.");
      } finally {
        advancingTutorial.current = false;
        setBusy(false);
      }
    }} />;
  }

  if (screen === "create") {
    return (
      <div className="fixed inset-0">
        <CharacterCreator
          initial={draftLook}
          name={name.trim()}
          onBack={() => setScreen("auth")}
          onDone={register}
          doneLabel="HIT THE STREETS →"
          busy={busy}
          error={error}
        />
      </div>
    );
  }

  if (screen === "firstLook" && session) {
    return (
      <div className="fixed inset-0">
        <CharacterCreator
          initial={session.look}
          name={session.name}
          doneLabel="LOOKIN' GOOD →"
          busy={busy}
          error={error}
          onDone={async (look) => {
            setBusy(true);
            try {
              await post("/api/profile", { token: session.token, look });
              const s = { ...session, look, hasLook: true };
              setSession(s);
              setScreen(tutorialRequired(s.tutorialStep) ? "tutorial" : "game");
            } catch (e) {
              setError(e instanceof Error ? e.message : "Couldn't save");
            } finally {
              setBusy(false);
            }
          }}
        />
      </div>
    );
  }

  const inputCls =
    "w-full rounded-xl border border-white/15 bg-black/50 px-4 py-3.5 text-base text-white placeholder:text-zinc-500 outline-none transition focus:border-yellow-300 focus:bg-black/70";

  return (
    <main className="fixed inset-0 overflow-y-auto bg-zinc-950 text-white">
      <style>{`
        @keyframes floaty { 0%,100% { transform: translateY(0) rotate(-2deg) } 50% { transform: translateY(-6px) rotate(2deg) } }
        @keyframes flicker { 0%,19%,21%,23%,25%,54%,56%,100% { opacity: 1 } 20%,24%,55% { opacity: .55 } }
        @keyframes slideUp { from { opacity: 0; transform: translateY(16px) } to { opacity: 1; transform: none } }
      `}</style>
      <div className="pointer-events-none fixed inset-0 scale-105 bg-[url('/images/hero.jpg')] bg-cover bg-center" />
      <div className="pointer-events-none fixed inset-0 bg-gradient-to-b from-black/40 via-black/70 to-black" />
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_50%_0%,rgba(168,85,247,0.25),transparent_60%)]" />

      <div className="relative mx-auto flex min-h-full max-w-md flex-col items-center justify-center gap-5 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-[max(1.25rem,env(safe-area-inset-top))]">
        {/* logo */}
        <div className="text-center">
          <div className="text-5xl" style={{ animation: "floaty 3s ease-in-out infinite" }}>
            🗑️⚡🛋️
          </div>
          <h1
            className="mt-2 text-[3.4rem] font-black italic leading-none tracking-tight text-yellow-300 drop-shadow-[0_4px_0_#7c2d12]"
            style={{ animation: "flicker 6s infinite" }}
          >
            CURB ALERT
          </h1>
          <p className="mt-1 text-sm font-black uppercase tracking-[0.25em] text-fuchsia-300">Tweaker Simulator Online</p>
        </div>

        {screen === "loading" && (
          <div className="flex flex-col items-center gap-3 py-10 text-zinc-300">
            <div className="h-10 w-10 animate-spin rounded-full border-4 border-yellow-300 border-t-transparent" />
            Loading the streets…
          </div>
        )}

        {screen === "welcome" && session && (
          <div className="w-full overflow-hidden rounded-3xl border border-white/10 bg-black/60 backdrop-blur-md" style={{ animation: "slideUp .4s ease-out" }}>
            <div className="relative h-56 bg-[radial-gradient(circle_at_50%_40%,#4c1d95,transparent_70%)]">
              <CharacterPreview look={session.look} className="h-full w-full" />
            </div>
            <div className="p-5 pt-2 text-center">
              <div className="text-xs font-bold uppercase tracking-widest text-zinc-400">Welcome back</div>
              <div className="text-3xl font-black text-white">{session.name}</div>
              <div className="mt-1 text-sm text-zinc-400">
                💵 ${session.state.cash.toLocaleString()} · 🔓 {session.state.stats.breakins} break-ins · 🚗 {session.state.stats.cars} cars
              </div>
              <button
                onClick={() => startGame(session)}
                className="mt-4 w-full rounded-2xl bg-yellow-300 py-4 text-lg font-black text-zinc-900 shadow-[0_6px_0_#a16207] transition active:translate-y-1 active:shadow-[0_2px_0_#a16207]"
              >
                ▶ PLAY
              </button>
              <button onClick={logout} className="mt-3 text-sm font-bold text-zinc-400 underline-offset-4 hover:underline">
                Not you? Log in with a different account
              </button>
            </div>
          </div>
        )}

        {screen === "auth" && (
          <div className="w-full rounded-3xl border border-white/10 bg-black/60 p-5 backdrop-blur-md" style={{ animation: "slideUp .4s ease-out" }}>
            {/* tabs */}
            <div className="mb-5 grid grid-cols-2 rounded-2xl bg-white/5 p-1">
              {(["login", "signup"] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => {
                    setMode(m);
                    setError("");
                  }}
                  className={`rounded-xl py-2.5 text-sm font-black transition ${mode === m ? "bg-yellow-300 text-zinc-900 shadow" : "text-zinc-300"}`}
                >
                  {m === "login" ? "LOG IN" : "NEW PLAYER"}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (mode === "login") login();
                else toCreator();
              }}
              className="space-y-3"
            >
              <div>
                <label className="mb-1 block text-[11px] font-black uppercase tracking-wider text-zinc-400">Street name</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={16}
                  autoComplete="username"
                  autoCapitalize="off"
                  placeholder={mode === "signup" ? "e.g. Scratchy Steve" : "Your street name"}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-black uppercase tracking-wider text-zinc-400">Password</label>
                <div className="relative">
                  <input
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    type={showPw ? "text" : "password"}
                    autoComplete={mode === "login" ? "current-password" : "new-password"}
                    placeholder={mode === "signup" ? "At least 6 characters" : "••••••••"}
                    className={`${inputCls} pr-14`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg px-2 py-1 text-lg"
                    aria-label="Toggle password visibility"
                  >
                    {showPw ? "🙈" : "👁️"}
                  </button>
                </div>
              </div>
              {mode === "signup" && (
                <div>
                  <label className="mb-1 block text-[11px] font-black uppercase tracking-wider text-zinc-400">Confirm password</label>
                  <input
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    type={showPw ? "text" : "password"}
                    autoComplete="new-password"
                    placeholder="Type it again"
                    className={inputCls}
                  />
                </div>
              )}

              {error && <div className="rounded-xl border border-red-500/40 bg-red-500/15 px-3 py-2 text-sm font-bold text-red-300">⚠️ {error}</div>}

              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-2xl bg-yellow-300 py-4 text-lg font-black text-zinc-900 shadow-[0_6px_0_#a16207] transition active:translate-y-1 active:shadow-[0_2px_0_#a16207] disabled:opacity-60"
              >
                {busy ? "…" : mode === "login" ? "LOG IN" : "NEXT: CREATE YOUR CHARACTER →"}
              </button>
            </form>

            <p className="mt-4 text-center text-sm text-zinc-400">
              {mode === "login" ? "New to the streets? " : "Already have an account? "}
              <button
                onClick={() => {
                  setMode(mode === "login" ? "signup" : "login");
                  setError("");
                }}
                className="font-black text-yellow-300"
              >
                {mode === "login" ? "Create an account" : "Log in"}
              </button>
            </p>
          </div>
        )}

        {(screen === "auth" || screen === "welcome") && (
          <>
            <ul className="grid w-full grid-cols-3 gap-2 text-center text-[11px] text-zinc-300">
              {[
                ["🌆", "Open world"],
                ["👥", "Multiplayer"],
                ["🔓", "Break-ins"],
                ["🚗", "Steal cars"],
                ["🏠", "Buy the city"],
                ["📅", "Monthly wipe"],
              ].map(([i, t]) => (
                <li key={t} className="rounded-xl bg-black/50 py-2 backdrop-blur">
                  <div className="text-lg">{i}</div>
                  {t}
                </li>
              ))}
            </ul>
            <InstallApp />
            <p className="text-center text-[10px] text-zinc-500">
              A satirical game. Drugs ruin real lives. If you or someone you know is struggling, call SAMHSA 1-800-662-4357.
            </p>
          </>
        )}
      </div>
    </main>
  );
}
