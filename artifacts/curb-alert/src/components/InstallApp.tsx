"use client";

import { useEffect, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export default function InstallApp({ compact = false }: { compact?: boolean }) {
  const [evt, setEvt] = useState<BeforeInstallPromptEvent | null>(null);
  const [platform, setPlatform] = useState<"ios" | "android" | "desktop" | "installed">("desktop");
  const [showIos, setShowIos] = useState(false);

  useEffect(() => {
    const ua = navigator.userAgent;
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      window.matchMedia("(display-mode: fullscreen)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true ||
      "Capacitor" in window;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPlatform(standalone ? "installed" : /iPhone|iPad|iPod/.test(ua) ? "ios" : /Android/.test(ua) ? "android" : "desktop");
    const handler = (e: Event) => {
      e.preventDefault();
      setEvt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  if (platform === "installed") return null;

  const install = async () => {
    if (evt) {
      await evt.prompt();
      setEvt(null);
    } else if (platform === "ios") {
      setShowIos((v) => !v);
    } else {
      setShowIos((v) => !v);
    }
  };

  return (
    <div className={`w-full rounded-2xl border border-white/10 bg-black/60 ${compact ? "p-3" : "p-4"} backdrop-blur`}>
      <div className="flex items-center gap-3">
        <img src="/icons/icon-192.png" alt="" className="h-12 w-12 rounded-xl" />
        <div className="flex-1">
          <div className="font-black">Get the app</div>
          <div className="text-xs text-zinc-400">Plays full screen on Android & iOS</div>
        </div>
        <button onClick={install} className="rounded-xl bg-white px-4 py-2 text-sm font-black text-zinc-900 active:scale-95">
          {evt ? "Install" : "How?"}
        </button>
      </div>
      {showIos && (
        <div className="mt-3 space-y-1 text-xs text-zinc-300">
          {platform === "ios" ? (
            <p>
              <b>iPhone/iPad:</b> In Safari, tap <b>Share ⬆️</b> and then <b>Add to Home Screen</b>.
            </p>
          ) : platform === "android" ? (
            <p>
              <b>Android:</b> In Chrome, tap <b>⋮</b> and then <b>Install app</b> (or <b>Add to Home screen</b>).
            </p>
          ) : (
            <p>
              <b>Desktop:</b> Click the install icon in your browser&apos;s address bar. On a phone, open this page to install it.
            </p>
          )}
          <p className="text-zinc-500">Native store builds for Google Play and the App Store come from the bundled Capacitor projects (android/ and ios/).</p>
        </div>
      )}
    </div>
  );
}
