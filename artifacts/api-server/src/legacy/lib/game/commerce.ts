import type { Building } from "./world";
import type { Look } from "./look";
import { FOOD, capacityOf, weightOf, type PlayerState } from "./types";

export { FOOD } from "./types";
export const CLOTHING: Record<string, { name: string; price: number; look: Partial<Look> }> = {
  tee: { name: "Ocean T-shirt", price: 35, look: { top: "tshirt", topColor: "#0ea5e9" } },
  jacket: { name: "Red street jacket", price: 90, look: { top: "jacket", topColor: "#b91c1c" } },
  jeans: { name: "Midnight jeans", price: 45, look: { pantsColor: "#2563eb" } },
  shoes: { name: "Fresh white sneakers", price: 55, look: { shoesColor: "#f8fafc" } },
  cap: { name: "Black cap", price: 25, look: { hat: "cap", hatColor: "#27272a" } },
  street: { name: "Streetwear outfit", price: 150, look: { top: "hoodie", topColor: "#4c1d95", pantsColor: "#27272a", shoesColor: "#f8fafc", hat: "backwards", hatColor: "#4c1d95" } },
  smart: { name: "City outfit", price: 220, look: { top: "jacket", topColor: "#27272a", pantsColor: "#6b7280", shoesColor: "#27272a", hat: "none", glasses: "shades" } },
};
export const SECURITY = [
  { name: "Reinforced locks", price: 150, description: "Break-ins take twice as long." },
  { name: "Security alarm", price: 350, description: "Locks plus a guaranteed alarm on break-in." },
  { name: "Reinforced doors", price: 700, description: "Alarm plus break-ins take four times as long." },
] as const;

export const CAMERA_COST = 1000;
/** Mansions have built-in cameras even before they have an owner. */
export function hasSecurityCameras(raw: unknown, b: Pick<Building, "id" | "kind">): boolean {
  return b.kind === "mansion" || (raw as { homeCameras?: Record<string, unknown> } | null)?.homeCameras?.[b.id] === 1;
}

/** Reuse existing store identities and geometry; never advance world RNG. */
export function shopKind(b: Pick<Building, "kind" | "id">): "grocery" | "clothing" | "guns" | "mechanics" | null {
  if (b.kind === "gunshop") return "guns";
  if (b.kind === "mechanic") return "mechanics";
  return b.kind === "store" ? (b.id % 2 === 0 ? "grocery" : "clothing") : null;
}
export function securityLevel(raw: unknown, buildingId: number): number {
  const value = (raw as { homeSecurity?: Record<string, unknown> } | null)?.homeSecurity?.[buildingId];
  return typeof value === "number" && Number.isInteger(value) ? Math.max(0, Math.min(3, value)) : 0;
}

/** Called only after authoritative replay, under the player's save lock. */
export function purchase(
  state: PlayerState, b: Building, action: string, owned: boolean,
): { cost: number; clothing?: Partial<Look> } {
  const [kind, id, extra, trailing] = action.split(":");
  if (kind === "carry") {
    if (shopKind(b) !== "grocery" || !Object.hasOwn(FOOD, id)) throw new Error("Visit a grocery store.");
    if (trailing !== undefined || !/^[1-9]\d*$/.test(extra ?? "")) throw new Error("Invalid quantity.");
    const n = Number(extra);
    if (!Number.isSafeInteger(n) || n > 100) throw new Error("Choose 1 to 100 items.");
    const food = FOOD[id as keyof typeof FOOD];
    if (state.cash < food.price * n) throw new Error("Not enough cash.");
    if (weightOf(state.inventory) + food.w * n > capacityOf(state)) throw new Error("Not enough room in your bag.");
    const key = `food_${id}`;
    state.inventory[key] = (state.inventory[key] ?? 0) + n;
    return { cost: food.price * n };
  }
  if (extra !== undefined) throw new Error("Unknown purchase.");
  if (kind === "food") {
    if (shopKind(b) !== "grocery" || !Object.hasOwn(FOOD, id)) throw new Error("Visit a grocery store.");
    const food = FOOD[id as keyof typeof FOOD];
    if (state.health >= 100) throw new Error("Your health is already full.");
    if (state.cash < food.price) throw new Error("Not enough cash.");
    state.health = Math.min(100, state.health + food.heal);
    return { cost: food.price };
  }
  if (kind === "clothes") {
    if (shopKind(b) !== "clothing" || !Object.hasOwn(CLOTHING, id)) throw new Error("Visit a clothing shop.");
    const item = CLOTHING[id];
    const cost = state.ownedClothes.includes(id) ? 0 : item.price;
    if (state.cash < cost) throw new Error("Not enough cash.");
    if (!state.ownedClothes.includes(id)) state.ownedClothes.push(id);
    return { cost, clothing: item.look };
  }
  if (action === "security_camera") {
    if (!owned) throw new Error("You don't own this home.");
    if (hasSecurityCameras(state, b)) throw new Error("Cameras are already installed.");
    if (state.cash < CAMERA_COST) throw new Error("Not enough cash.");
    state.homeCameras[b.id] = 1;
    return { cost: CAMERA_COST };
  }
  if (action === "security") {
    if (!owned) throw new Error("You don't own this home.");
    const level = securityLevel(state, b.id);
    if (level >= SECURITY.length) throw new Error("Security is fully upgraded.");
    const upgrade = SECURITY[level];
    if (state.cash < upgrade.price) throw new Error("Not enough cash.");
    state.homeSecurity[b.id] = level + 1;
    return { cost: upgrade.price };
  }
  throw new Error("Unknown purchase.");
}
