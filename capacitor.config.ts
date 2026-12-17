import type { CapacitorConfig } from "@capacitor/cli";

/**
 * Native Android / iOS wrapper for Curb Alert.
 *
 * The game is an online multiplayer app (Next.js API + PostgreSQL), so the native
 * shell loads your deployed game server. Set CAP_SERVER_URL before syncing:
 *
 *   CAP_SERVER_URL=https://your-game.example.com npx cap sync
 */
const serverUrl = process.env.CAP_SERVER_URL;

const config: CapacitorConfig = {
  appId: "com.curbalert.game",
  appName: "Curb Alert",
  webDir: "mobile-shell",
  backgroundColor: "#09090b",
  ...(serverUrl
    ? {
        server: {
          url: serverUrl,
          cleartext: serverUrl.startsWith("http://"),
          androidScheme: "https",
        },
      }
    : {}),
  android: {
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
  },
  ios: {
    contentInset: "never",
    scrollEnabled: false,
    backgroundColor: "#09090b",
  },
};

export default config;
