import {settings} from "./config.js";

const radians = Math.PI / 180;
export const wrap = degrees => ((degrees + 180) % 360 + 360) % 360 - 180;

// Eje vertical del mundo expresado en los ejes físicos del teléfono.
export function worldUp({beta, gamma}) {
  const b = beta * radians;
  const g = gamma * radians;
  return {x: -Math.cos(b) * Math.sin(g), y: Math.sin(b), z: Math.cos(b) * Math.cos(g)};
}

export function phonePose(sample) {
  if (!sample || !Number.isFinite(sample.beta) || !Number.isFinite(sample.gamma)) return null;
  const up = worldUp(sample);
  const flat = Math.abs(up.z) >= 0.88;
  const sideways = Math.abs(up.x) > Math.abs(up.y);
  const posture = flat ? (up.z > 0 ? "faceUp" : "faceDown")
    : sideways ? (up.x > 0 ? "sideX" : "sideNegativeX")
      : up.y >= 0 ? "upright" : "inverted";

  // Con la pantalla plana se proyecta su borde superior, porque su normal apunta al cielo.
  const gamma = sample.gamma * radians;
  const azimuth = flat ? Math.sign(Math.cos(sample.beta * radians)) * 90
    : Math.atan2(-up.y * Math.cos(gamma), Math.sin(gamma)) / radians;
  const roll = flat ? null : -Math.atan2(up.x, up.y) / radians;
  return {
    posture,
    alpha: Number.isFinite(sample.alpha) ? wrap(azimuth + sample.alpha) : null,
    beta: flat ? null : Math.atan2(up.z, Math.hypot(up.x, up.y)) / radians,
    gamma: roll
  };
}

export function calibrate(samples) {
  if (samples.length < 5 || samples.at(-1).time - samples[0].time < 350) return null;
  const poses = samples.map(phonePose);
  const posture = poses[0]?.posture;
  if (!posture || poses.some(pose => pose?.posture !== posture)) return null;

  const neutral = {posture};
  for (const axis of ["alpha", "beta", "gamma"]) {
    if (poses.some(pose => pose[axis] === null)) {
      neutral[axis] = null;
      continue;
    }
    const first = poses[0][axis];
    const offsets = poses.map(pose => wrap(pose[axis] - first));
    if (Math.max(...offsets) - Math.min(...offsets) > 5) return null;
    neutral[axis] = wrap(first + offsets.reduce((sum, value) => sum + value, 0) / offsets.length);
  }
  return neutral;
}

const definitions = [
  ["alpha", settings.yawThreshold, "cabinRight", "cabinLeft"],
  ["beta", settings.tiltThreshold, "forward", "reverse"],
  ["gamma", settings.tiltThreshold, "right", "left"]
];

export function orientation(sample, neutral, previous, active) {
  const pose = phonePose(sample);
  if (!pose) return {filtered: {}, key: "conflict"};
  if (pose.posture !== neutral.posture) return {filtered: {}, key: "reposition"};

  const filtered = {};
  const offsets = {};
  const candidates = new Map();
  const sideways = pose.posture === "sideX" || pose.posture === "sideNegativeX";
  for (const [axis, threshold, positive, negative] of definitions) {
    if (pose[axis] === null || neutral[axis] === null || (sideways && axis === "beta")) continue;
    // El rumbo matemático aumenta en sentido contrario al giro hacia la derecha.
    const offset = axis === "alpha" ? neutral[axis] - pose[axis] : pose[axis] - neutral[axis];
    const value = wrap(offset);
    offsets[axis] = value;
    const prior = previous?.[axis] ?? value;
    filtered[axis] = wrap(prior + 0.44 * wrap(value - prior));
    const key = sideways && axis === "gamma"
      ? filtered[axis] >= 0 ? "cabinRight" : "cabinLeft"
      : filtered[axis] >= 0 ? positive : negative;
    if (Math.abs(filtered[axis]) >= threshold - (active === key ? settings.hysteresis : 0)) {
      const strength = Math.abs(filtered[axis]) / threshold;
      candidates.set(key, Math.max(strength, candidates.get(key) ?? 0));
    }
  }

  if (Object.values(offsets).every(value => Math.abs(value) <= 3.5)) {
    return {filtered: offsets, key: "stop"};
  }
  const [strongest, second] = [...candidates].sort((first, second) => second[1] - first[1]);
  const conflict = second && strongest[1] < second[1] * 1.4;
  return {filtered, key: conflict ? "conflict" : strongest?.[0] ?? "stop"};
}
