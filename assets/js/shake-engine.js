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

const maxPhaseMs = 350;
const confirmationMs = 12;
const launchWindowMs = 120;

export class ShakeEngine {
  phase = null;
  blockedUntil = 0;
  quietSince = null;

  expire(time) {
    if (!this.phase || time - this.phase.time <= (this.phase.confirmed ? maxPhaseMs : launchWindowMs)) return false;
    const {confirmed} = this.phase;
    this.phase = null;
    if (!confirmed) return false;
    this.blockedUntil = time + 800;
    this.quietSince = null;
    return true;
  }

  update(value, time, {length = Math.abs(value), estimated = false} = {}) {
    if (this.blockedUntil) {
      this.quietSince = length < 2 ? (this.quietSince ?? time) : null;
      if (time < this.blockedUntil || this.quietSince === null || time - this.quietSince < 120) return {busy: false};
      this.blockedUntil = 0;
    }
    if (this.expire(time)) return {busy: false, expired: true};
    const launchThreshold = estimated ? 4.6 : 3.6;
    const magnitude = Math.abs(value);
    const sign = Math.sign(value);
    const strongLaunch = magnitude >= launchThreshold && magnitude >= length * 0.5;
    if (!this.phase) {
      if (strongLaunch) this.phase = {sign, time, confirmed: false};
      return {busy: Boolean(this.phase)};
    }
    const elapsed = time - this.phase.time;
    if (!this.phase.confirmed) {
      if (sign === this.phase.sign && magnitude >= launchThreshold * 0.7 &&
          magnitude >= length * 0.5 && elapsed >= confirmationMs) {
        this.phase.confirmed = true;
      } else if (sign !== this.phase.sign && strongLaunch) {
        this.phase = {sign, time, confirmed: false};
      }
      return {busy: true};
    }
    if (sign === this.phase.sign || elapsed < 30 || !(magnitude >= 2.2 && magnitude >= length * 0.42)) {
      return {busy: true};
    }
    const key = this.phase.sign > 0 ? "up" : "down";
    this.phase = null;
    this.blockedUntil = time + 800;
    this.quietSince = null;
    return {busy: false, key};
  }
}
