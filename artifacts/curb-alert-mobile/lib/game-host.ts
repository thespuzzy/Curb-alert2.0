/** Only public configuration belongs here; the game owns credentials and saves. */
export function gameEndpoint(raw: string | undefined, development: boolean): string {
  if (!raw) throw new Error("The game service is not configured. Set EXPO_PUBLIC_GAME_URL to the published HTTPS game address and rebuild.");
  const url = new URL(raw);
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("The game service must use HTTPS without embedded credentials.");
  }
  if (!development && (url.hostname.endsWith(".replit.dev") || url.hostname === "localhost" || url.hostname === "127.0.0.1")) {
    throw new Error("A release must use the published game service, not a development address.");
  }
  url.search = "";
  url.hash = "";
  url.searchParams.set("mobileHost", "1");
  return url.href;
}

export function navigationPolicy(destination: string, gameUrl: string): "game" | "external" | "block" {
  try {
    const url = new URL(destination);
    if (url.protocol !== "https:" || url.username || url.password) return "block";
    return url.origin === new URL(gameUrl).origin ? "game" : "external";
  } catch { return "block"; }
}

/** Explain an off-site redirect without exposing its query string or fragment. */
export function blockedExternalMessage(destination: string): string {
  try {
    const url = new URL(destination);
    if (url.protocol === "https:" && !url.username && !url.password) {
      return `The game tried to open ${url.hostname} outside the app. It was stopped so Curb Alert stays in Expo Go.`;
    }
  } catch { /* Do not reveal malformed destinations. */ }
  return "The game tried to open an external page. It was stopped so Curb Alert stays in Expo Go.";
}

export function lifecycleScript(active: boolean): string {
  return `window.dispatchEvent(new CustomEvent("curb-alert-host-state",{detail:{active:${active}}}));true;`;
}
