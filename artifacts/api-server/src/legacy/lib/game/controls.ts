export interface ControlValues { movement: number; driving: number; camera: number }
export interface VehicleControls { steer: number; gas: number; brake: number; reverse: boolean }
export const CONTROL_STORAGE_KEY = "tweaker_controls";
export type StickAxis = "free" | "vertical" | "horizontal";
/** Travel of the on-screen stick, in CSS pixels, from centre to rim. */
export const STICK_RADIUS = 50;
/** On foot the stick moves in any direction in either orientation. In a vehicle
 * it acts like a steering wheel, so vertical drift never changes steering. */
export function movementStickAxis(inVehicle: boolean): StickAxis {
  return inVehicle ? "horizontal" : "free";
}
/** Keep the thumb indicator inside the stick rim and aligned to its active axis. */
export function joystickKnob(dx: number, dy: number, axis: StickAxis = "free") {
  if (axis === "vertical") dx = 0;
  if (axis === "horizontal") dy = 0;
  const length = Math.hypot(dx, dy);
  if (!Number.isFinite(length) || !length) return { dx: 0, dy: 0 };
  const scale = Math.min(1, STICK_RADIUS / length);
  return { dx: dx * scale, dy: dy * scale };
}
/** Swipe-look gain: default sensitivity turns about 43° per 100 px. */
export function cameraDragGain(sensitivity: number) {
  return sanitizeControls({ camera: sensitivity }).camera / 40;
}
export function sanitizeControls(value: unknown): ControlValues {
  const v = value && typeof value === "object" ? value as Partial<ControlValues> : {};
  const percent = (n: unknown) => typeof n === "number" && Number.isFinite(n)
    ? Math.round(Math.max(10, Math.min(200, n)) / 10) * 10 : 100;
  return { movement: percent(v.movement), driving: percent(v.driving),
    camera: v.camera === undefined ? 50 : percent(v.camera) };
}
/** Gain changes drag response, never maximum speed or the direction of input. */
export function joystickInput(dx: number, dy: number, sensitivity: number, axis: StickAxis = "free") {
  // Drop the locked axis before normalization so it cannot weaken or leak into
  // the live axis.
  if (axis === "vertical") dx = 0;
  if (axis === "horizontal") dy = 0;
  const gain = sanitizeControls({ movement: sensitivity }).movement / 100;
  const length = Math.hypot(dx, dy);
  if (!Number.isFinite(length) || !length) return { x: 0, y: 0 };
  const strength = Math.min(1, length / 50 * gain);
  return { x: dx / length * strength, y: dy / length * strength };
}

/** Shape steering independently of throttle, before world-space input is recorded. */
export function drivingInput(input: {x:number;y:number}, sensitivity: number) {
  const strength = Math.min(1, Math.hypot(input.x,input.y));
  if (!strength) return {x:0,y:0};
  const gain = sanitizeControls({driving:sensitivity}).driving / 100;
  const steering = Math.max(-Math.PI*.45,Math.min(Math.PI*.45,
    input.x * gain * Math.PI/3));
  const direction = input.y > 0 ? Math.PI-steering : steering;
  return {x:Math.sin(direction)*strength,y:-Math.cos(direction)*strength};
}

/** The HUD lightning meter is 0–100. Full acceleration begins at 75%. */
export function drivingAcceleration(energy: number) {
  const fraction = Math.max(0,Math.min(1,energy/75));
  return .35 + .65*fraction*fraction;
}

export function pedalSteering(axis: number, sensitivity: number) {
  const gain = sanitizeControls({driving:sensitivity}).driving/100;
  return Math.max(-1,Math.min(1,axis*gain));
}
