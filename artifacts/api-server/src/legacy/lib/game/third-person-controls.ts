export const MOVEMENT_KEYS = ["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"];

/** Convert screen axes into world axes before gameplay journals the input.
 * The camera is cosmetic and must never become part of authoritative replay. */
export function cameraRelativeInput(input: {x:number;y:number}, heading: number) {
  if (!input.x && !input.y) return {x:0,y:0};
  const length = Math.max(1, Math.hypot(input.x, input.y));
  const right = input.x / length, forward = -input.y / length;
  return {
    x: Math.max(-1, Math.min(1, Math.cos(heading) * forward - Math.sin(heading) * right)),
    y: Math.max(-1, Math.min(1, Math.sin(heading) * forward + Math.cos(heading) * right)),
  };
}

export function keyboardMovement(keys: Set<string>) {
  return {
    x: Number(keys.has("d") || keys.has("arrowright")) - Number(keys.has("a") || keys.has("arrowleft")),
    y: Number(keys.has("s") || keys.has("arrowdown")) - Number(keys.has("w") || keys.has("arrowup")),
  };
}

const wrapAngle = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
const quantize = (value: number) => Math.round(value * 1000) / 1000 || 0;
export const DEFAULT_ELEVATION = 0.32;
export const LOOK_HOLD = 1.5;
const LOOK_BLEND = 0.6;
export const WALK_FOLLOW_RATE = 1.1;

/** The player's look input takes priority, then the chase camera eases back in. */
export class ThirdPersonLook {
  firstPerson = false;
  heading = 0;
  elevation = DEFAULT_ELEVATION;
  freeLook = false;
  distance = Number.NaN;
  clearance = 1;
  private sinceLook = Number.POSITIVE_INFINITY;
  private settling = false;

  recenter(heading: number) {
    this.heading = heading;
    this.elevation = this.firstPerson ? 0 : DEFAULT_ELEVATION;
    this.freeLook = this.firstPerson;
    this.sinceLook = Number.POSITIVE_INFINITY;
    this.settling = false;
    this.distance = Number.NaN;
    this.clearance = 1;
  }

  settle() {
    this.sinceLook = Number.POSITIVE_INFINITY;
    this.freeLook = false;
    this.settling = true;
  }

  hold() {
    this.sinceLook = 0;
    this.freeLook = true;
    this.settling = false;
  }

  stick(input: {x:number;y:number}, dt: number, sensitivity = 100) {
    if (!Number.isFinite(input.x) || !Number.isFinite(input.y) || !Number.isFinite(dt) || dt <= 0) return;
    if (Math.hypot(input.x, input.y) < 0.01) return;
    const length = Math.max(1, Math.hypot(input.x, input.y));
    const step = Math.min(0.1, dt);
    const gain = Number.isFinite(sensitivity) ? Math.max(0.1, Math.min(2, sensitivity / 100)) : 1;
    this.drag(input.x / length * step * 360 * gain, input.y / length * step * 220 * gain);
  }

  drag(dx: number, dy: number) {
    if (!Number.isFinite(dx) || !Number.isFinite(dy) || (!dx && !dy)) return;
    this.hold();
    this.heading = wrapAngle(this.heading + dx * 0.006);
    this.elevation = Math.max(this.firstPerson ? -1.1 : 0.08,
      Math.min(1.05, this.elevation + dy * 0.004));
  }

  private assist(dt: number) {
    this.sinceLook += dt;
    if (this.sinceLook < LOOK_HOLD) return 0;
    this.freeLook = false;
    return this.sinceLook === Number.POSITIVE_INFINITY
      ? 1 : clamp01((this.sinceLook - LOOK_HOLD) / LOOK_BLEND);
  }

  followWalk(moveHeading: number | null, dt: number) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.settling = false;
    if (this.firstPerson) {
      this.sinceLook += dt;
      return;
    }
    const assist = this.assist(dt);
    if (!assist || moveHeading === null || !Number.isFinite(moveHeading)) return;
    const delta = wrapAngle(moveHeading - this.heading);
    const pull = Math.sin(delta) * clamp01(1 + Math.cos(delta));
    const step = WALK_FOLLOW_RATE * pull * assist * Math.min(dt, 0.1);
    this.heading = wrapAngle(this.heading + Math.max(-Math.abs(delta), Math.min(Math.abs(delta), step)));
  }

  followVehicle(heading: number, speed: number, dt: number) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const assist = this.assist(dt);
    if (!assist || !Number.isFinite(heading)) return;
    const delta = wrapAngle(heading - this.heading);
    if (this.settling && Math.abs(delta) < 0.02) this.settling = false;
    const pace = Number.isFinite(speed) ? Math.abs(speed) : 0;
    if (pace < 8 && !this.settling) return;
    const step = Math.min(dt, 0.1);
    const rate = (this.firstPerson ? 12 : 4.5 + 2.5 * clamp01(pace / 260)) * assist;
    this.heading = wrapAngle(this.heading + delta * (1 - Math.exp(-rate * step)));
    const rest = this.firstPerson ? 0 : DEFAULT_ELEVATION;
    this.elevation += (rest - this.elevation) * (1 - Math.exp(-2 * assist * step));
  }
}

/** Smooths movement input in the current view's world-space basis. */
export class WalkingInput {
  private x = 0;
  private y = 0;
  reset() { this.x = this.y = 0; }
  update(stick: {x:number;y:number}, viewHeading: number, dt: number) {
    const idle = Math.hypot(stick.x, stick.y) <= 0.05;
    const target = idle ? {x:0,y:0} : cameraRelativeInput(stick, viewHeading);
    const speedingUp = Math.hypot(target.x, target.y) > Math.hypot(this.x, this.y);
    const blend = Number.isFinite(dt) && dt > 0
      ? 1 - Math.exp(-(speedingUp ? 14 : 20) * Math.min(dt, 0.1)) : 1;
    this.x += (target.x - this.x) * blend;
    this.y += (target.y - this.y) * blend;
    if (idle && Math.hypot(this.x, this.y) < 0.08) this.reset();
    return {x:quantize(this.x), y:quantize(this.y)};
  }
}
