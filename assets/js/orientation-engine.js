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
  if (up.y < 0.3) return null;

  // Proyectar la normal de la pantalla elimina el efecto de girar el teléfono como un volante.
  const g = sample.gamma * radians;
  const azimuth = Math.atan2(-up.y * Math.cos(g), Math.sin(g)) / radians;
  return {
    alpha: Number.isFinite(sample.alpha) ? wrap(azimuth + sample.alpha) : null,
    beta: Math.atan2(up.z, Math.hypot(up.x, up.y)) / radians,
    gamma: -Math.atan2(up.x, up.y) / radians
  };
}

export function calibrate(samples) {
  if (samples.length < 5 || samples.at(-1).time - samples[0].time < 350) return null;
  if (samples.some(sample => worldUp(sample).y < 0.5)) return null;
  const poses = samples.map(phonePose);
  if (poses.some(pose => !pose)) return null;

  const neutral = {};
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

  const filtered = {};
  const candidates = [];
  for (const [axis, threshold, positive, negative] of definitions) {
    if (pose[axis] === null || neutral[axis] === null) continue;
    // El rumbo matemático aumenta en sentido contrario al giro hacia la derecha.
    const offset = axis === "alpha" ? neutral[axis] - pose[axis] : pose[axis] - neutral[axis];
    const value = wrap(offset);
    const prior = previous?.[axis] ?? value;
    filtered[axis] = wrap(prior + 0.44 * wrap(value - prior));
    const key = filtered[axis] >= 0 ? positive : negative;
    if (Math.abs(filtered[axis]) >= threshold - (active === key ? settings.hysteresis : 0)) {
      candidates.push({key, strength: Math.abs(filtered[axis]) / threshold});
    }
  }

  candidates.sort((first, second) => second.strength - first.strength);
  const [strongest, second] = candidates;
  const conflict = second && strongest.strength < second.strength * 1.4;
  return {filtered, key: conflict ? "conflict" : strongest?.key ?? "stop"};
}

function horizontalReference(sample) {
  if (!sample) return null;
  const up = worldUp(sample);
  if (Math.abs(up.z) >= 0.83) return "top";
  return Math.abs(up.x) >= 0.6 && Math.abs(up.x) > Math.abs(up.y) ? "screen" : null;
}

function horizontalPose(sample, reference) {
  const up = worldUp(sample);
  const gamma = sample.gamma * radians;
  const effectiveAzimuth = reference === "top"
    ? Math.sign(Math.cos(sample.beta * radians)) * 90
    : Math.atan2(-up.y * Math.cos(gamma), Math.sin(gamma)) / radians;
  return {
    alpha: Number.isFinite(sample.alpha) ? wrap(effectiveAzimuth + sample.alpha) : null,
    gamma: reference === "screen" ? -Math.atan2(up.x, up.y) / radians : null
  };
}

export function calibrateCabin(samples) {
  if (samples.length < 5 || samples.at(-1).time - samples[0].time < 350) return null;
  const reference = horizontalReference(samples.at(-1));
  if (!reference || samples.some(sample => horizontalReference(sample) !== reference)) return null;
  const poses = samples.map(sample => horizontalPose(sample, reference));
  const neutral = {reference};

  for (const axis of ["alpha", "gamma"]) {
    if (poses.some(pose => pose[axis] === null)) {
      neutral[axis] = null;
      continue;
    }
    const origin = poses[0][axis];
    const offsets = poses.map(pose => wrap(pose[axis] - origin));
    if (Math.max(...offsets) - Math.min(...offsets) > 5) return null;
    neutral[axis] = wrap(origin + offsets.reduce((sum, value) => sum + value, 0) / offsets.length);
  }
  return neutral.alpha === null && neutral.gamma === null ? null : neutral;
}

export function cabinOrientation(sample, neutral, previous, active) {
  const up = worldUp(sample);
  if ((neutral.reference === "top" && Math.abs(up.z) < 0.65) ||
      (neutral.reference === "screen" && Math.abs(up.x) < 0.45)) return {filtered: {}, key: "conflict"};

  const pose = horizontalPose(sample, neutral.reference);
  const filtered = {};
  const candidates = [];
  for (const [axis, threshold, sign] of [
    ["alpha", settings.yawThreshold, -1], ["gamma", settings.tiltThreshold, 1]
  ]) {
    if (pose[axis] === null || neutral[axis] === null) continue;
    const offset = wrap(sign * (pose[axis] - neutral[axis]));
    const prior = previous?.[axis] ?? offset;
    filtered[axis] = Math.abs(offset) <= 3 ? offset : wrap(prior + 0.44 * wrap(offset - prior));
    const key = filtered[axis] > 0 ? "cabinRight" : "cabinLeft";
    if (Math.abs(filtered[axis]) >= threshold - (active === key ? settings.hysteresis : 0)) {
      candidates.push({key, strength: Math.abs(filtered[axis]) / threshold});
    }
  }
  candidates.sort((first, second) => second.strength - first.strength);
  const [first, second] = candidates;
  const conflict = second && first.key !== second.key && first.strength < second.strength * 1.4;
  return {filtered, key: conflict ? "conflict" : first?.key ?? "stop"};
}
