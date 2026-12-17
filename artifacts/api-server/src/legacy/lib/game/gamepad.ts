/** Browser Gamepad API standard layout. Bindings are local presentation input,
 * converted to ordinary replayed gameplay commands/controls by Game. */
export const GAMEPAD_STORAGE_KEY = "curb_gamepad_bindings";
export const GAMEPAD_ACTIONS = {
  interact: "Interact / set lock pin", attack: "Attack / drive-by", exit: "Exit vehicle",
  use: "Use product", cycle: "Cycle weapon", map: "Open map", menu: "Open / close menu",
  gas: "Accelerate", brake: "Brake / reverse",
} as const;
export type GamepadAction = keyof typeof GAMEPAD_ACTIONS;
export type GamepadBindings = Record<GamepadAction, number>;
export const DEFAULT_GAMEPAD_BINDINGS: GamepadBindings = {
  interact: 0, attack: 2, exit: 1, use: 3, cycle: 4, map: 8, menu: 9, gas: 7, brake: 6,
};
export const GAMEPAD_BUTTON_NAMES = ["A / Cross", "B / Circle", "X / Square", "Y / Triangle", "Left bumper", "Right bumper", "Left trigger", "Right trigger", "View / Select", "Menu / Start", "Left stick click", "Right stick click", "D-pad up", "D-pad down", "D-pad left", "D-pad right", "Home"];
export function sanitizeGamepadBindings(value: unknown): GamepadBindings {
  const raw = value && typeof value === "object" ? value as Partial<GamepadBindings> : {};
  const result = { ...DEFAULT_GAMEPAD_BINDINGS };
  // Apply unique values in action order; reserve defaults for invalid or duplicate values.
  const used = new Set<number>();
  for (const key of Object.keys(DEFAULT_GAMEPAD_BINDINGS) as GamepadAction[]) {
    const n = raw[key];
    if (Number.isInteger(n) && n! >= 0 && n! < GAMEPAD_BUTTON_NAMES.length && !used.has(n!)) {
      result[key] = n!; used.add(n!);
    } else {
      const fallback = [DEFAULT_GAMEPAD_BINDINGS[key], ...GAMEPAD_BUTTON_NAMES.map((_, i) => i)].find(i => !used.has(i))!;
      result[key] = fallback; used.add(fallback);
    }
  }
  return result;
}
export function rebindGamepad(value: GamepadBindings, action: GamepadAction, button: number): GamepadBindings {
  if (!Number.isInteger(button) || button < 0 || button >= GAMEPAD_BUTTON_NAMES.length) return value;
  const next = { ...value };
  const other = (Object.keys(next) as GamepadAction[]).find(k => k !== action && next[k] === button);
  if (other) next[other] = next[action];
  next[action] = button;
  return next;
}
export function deadzone(value: number, threshold = 0.18): number {
  if (!Number.isFinite(value) || Math.abs(value) <= threshold) return 0;
  return Math.sign(value) * Math.min(1, (Math.abs(value) - threshold) / (1 - threshold));
}
export function readGamepad(): Gamepad | null {
  if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") return null;
  try { return Array.from(navigator.getGamepads()).find(p => p?.connected && p.mapping === "standard") ?? null; }
  catch { return null; }
}
