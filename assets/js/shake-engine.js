import {worldUp} from "./orientation-engine.js";

const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;

export function verticalAcceleration(acceleration, orientation) {
  return dot(acceleration, worldUp(orientation));
}

export function calibrateGravity(pairs) {
  if (pairs.length < 5) return null;
  const projections = pairs.map(({orientation, gravity}) => verticalAcceleration(gravity, orientation));
  const vertical = projections.reduce((sum, value) => sum + value, 0) / projections.length;
  if (Math.abs(vertical) < 8.5 || Math.abs(vertical) > 11) return null;

  const stable = pairs.every(({orientation, gravity}, index) =>
    Math.abs(projections[index] - vertical) < 0.8 &&
    Math.hypot(gravity.x, gravity.y, gravity.z) - Math.abs(projections[index]) < 0.28);
  return stable ? vertical : null;
}

export function shakeSample(motion, orientation, calibratedGravity) {
  if (motion.linear) {
    const {x, y, z} = motion.linear;
    return {vertical: verticalAcceleration(motion.linear, orientation), length: Math.hypot(x, y, z)};
  }
  if (!motion.gravity || calibratedGravity === null) return null;
  const up = worldUp(orientation);
  const {x, y, z} = motion.gravity;
  const vertical = (dot(motion.gravity, up) - calibratedGravity) * Math.sign(calibratedGravity);
  const length = Math.hypot(x - up.x * calibratedGravity, y - up.y * calibratedGravity, z - up.z * calibratedGravity);
  return {vertical, length};
}

const maxPhaseMs = 300;

export class ShakeEngine {
  phase = null;
  blockedUntil = 0;

  expire(time) {
    if (!this.phase || time - this.phase.time <= maxPhaseMs) return false;
    this.phase = null;
    this.blockedUntil = time + 800;
    return true;
  }

  update(value, time, {length = Math.abs(value), estimated = false} = {}) {
    if (time < this.blockedUntil) return {busy: false};
    if (this.expire(time)) return {busy: false, expired: true};
    const threshold = this.phase ? 3 : estimated ? 5.1 : 4.3;
    if (!Number.isFinite(value) || Math.abs(value) < threshold || Math.abs(value) < length * 0.65) {
      return {busy: Boolean(this.phase)};
    }
    const sign = Math.sign(value);
    if (!this.phase) {
      this.phase = {sign, time};
      return {busy: true};
    }
    if (sign === this.phase.sign || time - this.phase.time < 50) return {busy: true};
    this.phase = null;
    this.blockedUntil = time + 800;
    return {busy: false, key: sign < 0 ? "up" : "down"};
  }
}
