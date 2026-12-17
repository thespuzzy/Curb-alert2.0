import { createElement, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { gameEndpoint } from "@/lib/game-host";
import { useColors } from "@/hooks/useColors";
import GameStatus from "./GameStatus";

/** Browser preview uses the same live game, not a screenshot or native imitation. */
export default function GameHost() {
  const colors = useColors();
  const frame = useRef<HTMLIFrameElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string>();
  const [timedOut, setTimedOut] = useState(false);
  let url = "", configurationError: string | undefined;
  try { url = gameEndpoint(process.env.EXPO_PUBLIC_GAME_URL, __DEV__); }
  catch (e) { configurationError = (e as Error).message; }
  useEffect(() => {
    if (!url || error) return;
    const origin = new URL(url).origin;
    const state = () => frame.current?.contentWindow?.postMessage({ type: "curb-alert-host-state", active: !document.hidden }, origin);
    const message = (event: MessageEvent) => {
      if (event.origin !== origin || event.source !== frame.current?.contentWindow) return;
      if (event.data?.type === "curb-alert-ready" && event.data.version === 1) {
        setReady(true); setTimedOut(false); state();
      }
    };
    window.addEventListener("message", message);
    document.addEventListener("visibilitychange", state);
    // A cached child can announce readiness before React installs this listener.
    // Ask again rather than relying on a single, easily missed message.
    const hello = () => frame.current?.contentWindow?.postMessage({ type: "curb-alert-host-hello" }, origin);
    hello();
    const poll = setInterval(hello, 1500);
    return () => { clearInterval(poll); window.removeEventListener("message", message); document.removeEventListener("visibilitychange", state); };
  }, [url, error, attempt]);
  useEffect(() => {
    if (ready || error || configurationError) return;
    // Keep the frame alive after timeout: a cold development server may still
    // finish loading, and its late acknowledgement should recover automatically.
    const timer = setTimeout(() => setTimedOut(true), __DEV__ ? 90000 : 45000);
    return () => clearTimeout(timer);
  }, [attempt, ready, error, configurationError]);
  const retry = () => { setReady(false); setError(undefined); setTimedOut(false); setAttempt(value => value + 1); };
  const statusError = configurationError || error || (timedOut ? "The embedded game is taking too long to connect. Retry, or open the game directly if your browser blocks embedded previews." : undefined);
  return <View style={[styles.fill, { backgroundColor: colors.background }]}>
    {!configurationError && !error && createElement("iframe", {
      key: attempt, ref: frame, src: url, title: "Curb Alert live game",
      allow: "autoplay; fullscreen", referrerPolicy: "strict-origin",
      sandbox: "allow-scripts allow-same-origin allow-forms allow-pointer-lock allow-popups allow-popups-to-escape-sandbox",
      style: { width: "100%", height: "100%", flex: 1, border: 0, background: colors.background },
      onError: () => setError("Unable to reach Curb Alert. Check your connection and try again."),
    })}
    {(!ready || statusError) && <GameStatus error={statusError} retry={configurationError ? undefined : statusError ? retry : undefined}
      openGame={!configurationError && statusError ? () => window.location.assign(url) : undefined} />}
  </View>;
}
const styles = StyleSheet.create({ fill: { flex: 1 } });
