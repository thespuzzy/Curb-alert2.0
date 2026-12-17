/** Bump protocol for input vocabulary/encoding changes, rules for any change
 * affecting deterministic replay (including world generation/RNG), and runtime
 * for persisted shape changes. Never accept an old version without a deliberate
 * server-side migration. These numbers are compatibility IDs, not permissions. */
export const REPLAY_VERSION = Object.freeze({ protocol: 6, rules: 18 });
export const RUNTIME_VERSION = 2;

export class GameplayCompatibilityError extends Error {
  constructor(
    public readonly code: "CLIENT_REFRESH_REQUIRED" | "SAVE_RUNTIME_INCOMPATIBLE",
    message: string,
  ) { super(message); }
}

export function requireReplayVersion(raw: unknown): void {
  const v = raw as Partial<typeof REPLAY_VERSION> | null;
  if (!v || v.protocol !== REPLAY_VERSION.protocol || v.rules !== REPLAY_VERSION.rules) {
    throw new GameplayCompatibilityError("CLIENT_REFRESH_REQUIRED",
      "The gameplay version has changed. Refresh the game before playing or saving again. Your committed progress is safe.");
  }
}

export function incompatibleRuntime(): never {
  throw new GameplayCompatibilityError("SAVE_RUNTIME_INCOMPATIBLE",
    "This saved game needs a compatible game server. Refresh to reconnect; if this continues, try again after the server update. Your saved progress has not been changed.");
}
