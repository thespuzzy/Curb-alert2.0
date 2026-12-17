/** World rigs use the creator's model at this scale. Keep camera proportions
 * tied to the same ruler rather than using unscaled creator coordinates. */
export const WORLD_AVATAR_SCALE = .48;
export const WORLD_EYE_HEIGHT = (36 + .55 * 1.07) * WORLD_AVATAR_SCALE;
export const BICYCLE_RIDER_LIFT = 8;
export function firstPersonEyeHeight(vehicleModel: string | null = null) {
  if (vehicleModel === "bicycle") return WORLD_EYE_HEIGHT + BICYCLE_RIDER_LIFT;
  return vehicleModel ? 23 : WORLD_EYE_HEIGHT;
}
