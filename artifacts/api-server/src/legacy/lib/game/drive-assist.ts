import type { VehicleControls } from "./controls";

/** Raw steering and pedal input received from touch or keyboard controls. */
export interface DriveInput { steer: number; gas: boolean; brake: boolean }

const STOPPED = 14;
export const REVERSE_DELAY = 0.22;
const REVERSE_REST = 0.7;
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const quantize = (value: number) => Math.round(value * 1000) / 1000 || 0;

export function steeringCurve(axis: number) {
  if (!Number.isFinite(axis)) return 0;
  const size = Math.min(1, Math.abs(axis));
  if (size <= 0.06) return 0;
  return Math.sign(axis) * Math.pow((size - 0.06) / 0.94, 1.5);
}

export function steeringLock(speed: number, maxSpeed: number) {
  const pace = clamp((Math.abs(speed) / Math.max(1, maxSpeed) - 0.25) / 0.75, 0, 1);
  return 0.82 * (1 - 0.56 * pace * pace * (3 - 2 * pace));
}

/** Smooths steering and pedals without changing the engine's replay input shape. */
export class DriveAssist {
  private steer = 0;
  private gas = 0;
  private brake = 0;
  private stopTimer = 0;
  private restTimer = 0;
  private auto = false;
  private manual = false;

  get reverse() { return this.manual || this.auto; }

  reset() {
    this.steer = this.gas = this.brake = this.stopTimer = this.restTimer = 0;
    this.auto = this.manual = false;
  }

  release() {
    this.steer = this.gas = this.brake = this.stopTimer = 0;
  }

  toggleGear() {
    const reverse = !this.reverse;
    this.auto = false;
    this.manual = reverse;
    this.stopTimer = this.restTimer = 0;
    return reverse;
  }

  update(input: DriveInput, speed: number, maxSpeed: number, dt: number): VehicleControls {
    dt = Number.isFinite(dt) ? clamp(dt, 0, 0.1) : 0;
    if (!Number.isFinite(speed)) speed = 0;

    const target = steeringCurve(input.steer) * steeringLock(speed, maxSpeed);
    const unwinding = Math.abs(target) < Math.abs(this.steer) || target * this.steer < 0;
    const turn = (unwinding ? 9 : 5.5) * dt;
    this.steer += clamp(target - this.steer, -turn, turn);

    let gas = false;
    let brake = false;
    if (input.gas && input.brake) {
      brake = true;
      this.stopTimer = 0;
    } else if (this.manual) {
      gas = input.gas;
      brake = input.brake;
    } else {
      if (!this.auto) {
        if (input.brake) {
          if (speed > STOPPED) {
            brake = true;
            this.stopTimer = 0;
          } else if (speed < -STOPPED) {
            this.auto = true;
          } else {
            brake = true;
            this.stopTimer += dt;
            if (this.stopTimer >= REVERSE_DELAY) this.auto = true;
          }
        } else {
          this.stopTimer = 0;
          gas = input.gas;
        }
      }
      if (this.auto) {
        this.stopTimer = 0;
        brake = false;
        if (input.gas) {
          if (speed < -STOPPED) brake = true;
          else {
            this.auto = false;
            gas = true;
          }
          this.restTimer = 0;
        } else if (input.brake) {
          gas = true;
          this.restTimer = 0;
        } else {
          this.restTimer += dt;
          if (Math.abs(speed) < STOPPED && this.restTimer >= REVERSE_REST) this.auto = false;
        }
      }
    }

    this.gas = gas ? Math.min(1, Math.max(this.gas, 0.4) + dt * 2.4) : 0;
    this.brake = brake ? Math.min(0.85, Math.max(this.brake, 0.4) + dt * 1.1) : 0;
    return {
      steer: quantize(clamp(this.steer, -1, 1)),
      gas: quantize(this.gas),
      brake: quantize(this.brake),
      reverse: this.reverse,
    };
  }
}
