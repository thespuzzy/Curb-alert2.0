"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AUDIO_STORAGE_KEY, DEFAULT_AUDIO, GameAudio, sanitizeAudio, type AudioPlaybackStatus, type AudioSettings as Values } from "@/lib/game/audio";
import AudioSettings from "./AudioSettings";
import { HOST_STATE_EVENT, hostIsActive } from "@/lib/mobile-host";

const AudioContext = createContext<{
  sound: React.RefObject<GameAudio | null>;
  open: boolean;
  setOpen: (open: boolean) => void;
  setInGame: (inGame: boolean) => void;
} | null>(null);

export function useGameAudio() {
  const value = useContext(AudioContext);
  if (!value) throw new Error("GameAudioProvider is missing");
  return value;
}

export default function GameAudioProvider({ children }: { children: ReactNode }) {
  const sound = useRef<GameAudio | null>(null);
  const [settings, setSettings] = useState<Values>({ ...DEFAULT_AUDIO });
  const [open, setOpen] = useState(false);
  const [inGame, setInGame] = useState(false);
  const inGameRef = useRef(inGame);
  useEffect(() => { inGameRef.current = inGame; }, [inGame]);
  const [storageError, setStorageError] = useState(false);
  const [playback, setPlayback] = useState<AudioPlaybackStatus>("locked");

  useEffect(() => {
    const audio = new GameAudio(setPlayback);
    sound.current = audio;
    let value = { ...DEFAULT_AUDIO };
    try { value = sanitizeAudio(JSON.parse(localStorage.getItem(AUDIO_STORAGE_KEY) ?? "null")); }
    catch { /* unavailable or malformed preferences use safe defaults */ }
    // Read device preferences after hydration; server rendering has no storage.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSettings(value);
    audio.configure(value);
    audio.setMenu(!inGameRef.current);
    audio.setHidden(document.hidden || !hostIsActive());
    audio.startAutomatically();
    const unlock = (event: Event) => {
      if (event instanceof KeyboardEvent && (event.repeat || event.ctrlKey || event.metaKey || event.altKey)) return;
      // Synchronous creation/resume inside a real gesture is essential on iOS.
      void audio.unlock().then(ready => {
        // Click handles mouse, touch and assistive activation once; the other
        // gesture listeners only unlock/resume the shared context.
        if (ready && event.type === "click") {
          if ((event.target as Element)?.closest?.("button")) audio.play("click");
        }
      });
    };
    const visibility = () => {
      audio.setHidden(document.hidden || !hostIsActive());
      if (!document.hidden && hostIsActive()) audio.startAutomatically();
    };
    const pageHide = () => audio.setHidden(true);
    window.addEventListener("pointerdown", unlock, true);
    window.addEventListener("pointerup", unlock, true);
    window.addEventListener("touchend", unlock, {capture:true,passive:true});
    window.addEventListener("click", unlock, true);
    window.addEventListener("keydown", unlock, true);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", pageHide);
    window.addEventListener("pageshow", visibility);
    window.addEventListener("focus", visibility);
    window.addEventListener(HOST_STATE_EVENT, visibility);
    return () => {
      window.removeEventListener("pointerdown", unlock, true);
      window.removeEventListener("pointerup", unlock, true);
      window.removeEventListener("touchend", unlock, true);
      window.removeEventListener("click", unlock, true);
      window.removeEventListener("keydown", unlock, true);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", pageHide);
      window.removeEventListener("pageshow", visibility);
      window.removeEventListener("focus", visibility);
      window.removeEventListener(HOST_STATE_EVENT, visibility);
      sound.current = null;
      audio.dispose();
    };
  }, []);

  const change = (value: Values) => {
    const next = sanitizeAudio(value);
    setSettings(next);
    sound.current?.configure(next);
    try {
      localStorage.setItem(AUDIO_STORAGE_KEY, JSON.stringify(next));
      setStorageError(false);
    } catch { setStorageError(true); }
  };
  const testSound = () => {
    // This explicitly labeled action enables effects even if old preferences
    // were muted/zero. Do not change the music volume.
    const next = {...settings,muted:false,effects:settings.effects || DEFAULT_AUDIO.effects};
    change(next);
    const audio = sound.current;
    if (audio) void audio.unlock().then(ready => {if (ready) audio.play("good");});
  };
  const statusText = settings.muted ? "All audio is muted."
    : playback === "ready" ? "Audio is running. If silent, check your device’s media volume and sound output."
    : playback === "unsupported" ? "This browser does not support game audio. Try an updated browser."
    : playback === "blocked" ? "Your browser blocked automatic audio. Tap anywhere to start sound."
    : "Audio starts automatically when allowed, or with your first tap.";
  return <AudioContext.Provider value={{ sound, open, setOpen, setInGame }}>
    {children}
    {!inGame && <button type="button" onClick={() => setOpen(true)}
      className="fixed right-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[70] min-h-11 rounded-lg border border-white/20 bg-zinc-950/90 px-4 text-sm font-bold text-white">
      Audio
    </button>}
    {open && <AudioSettings value={settings} onChange={change} onClose={() => setOpen(false)}
      onTest={testSound} statusText={statusText} />}
    {storageError && open && <p role="status" className="fixed inset-x-4 bottom-3 z-[90] rounded-lg bg-red-950 p-2 text-center text-xs text-white">
      Audio works, but this device could not save your volume preferences.
    </p>}
  </AudioContext.Provider>;
}
