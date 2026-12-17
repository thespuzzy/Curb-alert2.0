import { useEffect, useRef, useState } from "react";
import { Alert, AppState, BackHandler, StyleSheet, View } from "react-native";
import { WebView } from "react-native-webview";
import type { WebViewMessageEvent } from "react-native-webview";
import { useColors } from "@/hooks/useColors";
import { blockedExternalMessage, gameEndpoint, lifecycleScript, navigationPolicy } from "@/lib/game-host";
import GameStatus from "./GameStatus";

export default function GameHost() {
  const colors = useColors();
  const web = useRef<WebView<{}>>(null);
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string>();
  let url = "", configurationError: string | undefined;
  try { url = gameEndpoint(process.env.EXPO_PUBLIC_GAME_URL, __DEV__); }
  catch (e) { configurationError = (e as Error).message; }
  const active = useRef(AppState.currentState === "active");

  useEffect(() => {
    const state = AppState.addEventListener("change", next => {
      active.current = next === "active";
      web.current?.injectJavaScript(lifecycleScript(active.current));
    });
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      // Never navigate history or reload the live simulation on Android Back.
      Alert.alert("Leave Curb Alert?", "Use the game Menu to manage progress. Android may stop the app after you leave.", [
        { text: "Keep playing", style: "cancel" },
        { text: "Leave", onPress: () => BackHandler.exitApp() },
      ]);
      return true;
    });
    return () => { state.remove(); back.remove(); };
  }, []);

  useEffect(() => {
    if (ready || error || configurationError) return;
    const timer = setTimeout(() => setError("The game service did not respond. Check your internet connection, then try again."), 45000);
    return () => clearTimeout(timer);
  }, [attempt, ready, error, configurationError]);

  const onMessage = (event: WebViewMessageEvent) => {
    if (navigationPolicy(event.nativeEvent.url, url) !== "game") return;
    try {
      const message = JSON.parse(event.nativeEvent.data);
      if (message.type === "curb-alert-ready" && message.version === 1) {
        setReady(true);
        setError(undefined);
        web.current?.injectJavaScript(lifecycleScript(active.current));
      }
    } catch { /* Ignore unrelated page messages, never accept credentials or saves. */ }
  };
  const retry = () => { setReady(false); setError(undefined); setAttempt(value => value + 1); };
  return <View style={[styles.fill, { backgroundColor: colors.background }]}>
    {!configurationError && !error && <WebView<{}> key={attempt} ref={web} source={{ uri: url }}
      testID="game-webview" style={styles.fill}
      // Route every scheme through our strict gate below. A narrower WebView
      // whitelist makes RN auto-open nonmatching URLs via the OS before the gate.
      originWhitelist={["*"]}
      onShouldStartLoadWithRequest={request => {
        const policy = navigationPolicy(request.url, url);
        if (policy === "game") return true;
        if (policy === "external" && request.isTopFrame !== false) setError(blockedExternalMessage(request.url));
        return false;
      }}
      onMessage={onMessage}
      onError={() => setError("Unable to reach Curb Alert. Check your connection and try again.")}
      onHttpError={event => { if (event.nativeEvent.url === url) setError(`The game service returned an error (${event.nativeEvent.statusCode}). Please try again.`); }}
      onContentProcessDidTerminate={() => setError("Your phone stopped the game. Reconnect to load your last server-confirmed progress.")}
      onRenderProcessGone={() => setError("Your phone stopped the game. Reconnect to load your last server-confirmed progress.")}
      javaScriptEnabled domStorageEnabled sharedCookiesEnabled
      thirdPartyCookiesEnabled={false}
      allowFileAccess={false} allowFileAccessFromFileURLs={false} allowUniversalAccessFromFileURLs={false}
      mixedContentMode="never" javaScriptCanOpenWindowsAutomatically={false}
      setSupportMultipleWindows
      onOpenWindow={event => {
        if (navigationPolicy(event.nativeEvent.targetUrl, url) === "external")
          setError(blockedExternalMessage(event.nativeEvent.targetUrl));
      }}
      mediaPlaybackRequiresUserAction={false} allowsInlineMediaPlayback
      allowsFullscreenVideo={false}
      scrollEnabled={false} bounces={false} overScrollMode="never"
      contentInsetAdjustmentBehavior="never" automaticallyAdjustContentInsets={false}
      keyboardDisplayRequiresUserAction
      webviewDebuggingEnabled={__DEV__}
    />}
    {(!ready || error || configurationError) && <GameStatus error={configurationError || error} retry={configurationError ? undefined : error ? retry : undefined} />}
  </View>;
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
