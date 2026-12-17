/** Narrow host bridge: lifecycle only. Authentication and save authority stay in the game. */
export const HOST_STATE_EVENT = "curb-alert-host-state";
let active = true;
export const hostIsActive = () => active;

export function installMobileHost() {
  if (new URLSearchParams(location.search).get("mobileHost") !== "1") return () => {};
  const update = (event: Event) => {
    const value = (event as CustomEvent<{ active?: unknown }>).detail?.active;
    if (typeof value === "boolean") active = value;
  };
  // Capture updates the flag before child game/audio listeners observe it.
  window.addEventListener(HOST_STATE_EVENT, update, true);
  // The browser preview is an iframe; accept lifecycle only from its actual parent.
  let parentOrigin: string | undefined;
  try { parentOrigin = document.referrer ? new URL(document.referrer).origin : undefined; } catch { /* no parent */ }
  const announce = () => {
    const message = { type: "curb-alert-ready", version: 1 };
    const native = (window as unknown as { ReactNativeWebView?: { postMessage: (data: string) => void } }).ReactNativeWebView;
    native?.postMessage(JSON.stringify(message));
    if (parent !== window && parentOrigin) parent.postMessage(message, parentOrigin);
  };
  const fromParent = (event: MessageEvent) => {
    if (event.source !== parent || !parentOrigin || event.origin !== parentOrigin) return;
    if (event.data?.type === "curb-alert-host-hello") {
      announce();
      return;
    }
    if (event.data?.type === HOST_STATE_EVENT && typeof event.data.active === "boolean") {
      window.dispatchEvent(new CustomEvent(HOST_STATE_EVENT, { detail: { active: event.data.active } }));
    }
  };
  window.addEventListener("message", fromParent);
  announce();
  return () => {
    active = true;
    window.removeEventListener(HOST_STATE_EVENT, update, true);
    window.removeEventListener("message", fromParent);
  };
}
