import { ITEMS, capacityOf, weightOf, type HouseBox, type PlayerState } from "./types";

/** Pure economic operation; caller must lock both account rows and verify the heist. */
export function stealBoxItem(thief: PlayerState, owner: PlayerState, buildingId: number, boxId: number, key: string, quantity: number): number {
  if (!Number.isSafeInteger(boxId) || !Number.isSafeInteger(quantity) || quantity <= 0 || quantity > 1000000 || !Object.hasOwn(ITEMS, key)) throw new Error("Invalid loot request.");
  const box = owner.houseBoxes[String(buildingId)]?.find(b => b.id === boxId);
  if (!box || (box.items[key] ?? 0) < quantity) throw new Error("That loot is no longer in the box.");
  if (weightOf(thief.inventory) + ITEMS[key].w * quantity > capacityOf(thief)) throw new Error("Not enough room in your bag.");
  box.items[key] -= quantity;
  if (box.items[key] === 0) delete box.items[key];
  thief.inventory[key] = (thief.inventory[key] ?? 0) + quantity;
  return quantity;
}

export function boxInReach(box: Pick<HouseBox, "x" | "y">, playerX: number, playerY: number): boolean {
  return Math.hypot(box.x - playerX, box.y - playerY) <= 13;
}
