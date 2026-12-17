import { CAR_MODELS, type CarModelId } from "./vehicles";

/** Fictional game balancing only. Keys match a model, not every car in the city. */
export function theftTool(inventory: Record<string, number>, model: CarModelId) {
  if (model === "bicycle") return { item: "", label: "Bicycle", duration: 0, alarmMultiplier: 0 };
  if (inventory[`keys_${model}`] > 0) return { item: `keys_${model}`, label: `${CAR_MODELS[model].name} keys`, duration: 0.6, alarmMultiplier: 0 };
  if (inventory.jiggler > 0) return { item: "jiggler", label: "Car jiggler", duration: 3.5 * CAR_MODELS[model].hotwire, alarmMultiplier: 0.35 };
  if (inventory.screwdriver > 0) return { item: "screwdriver", label: "Screwdriver", duration: 9 * CAR_MODELS[model].hotwire, alarmMultiplier: 1 };
  return null;
}
