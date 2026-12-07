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

export function flatCabinHeading(sample, minimumUp = 0.85) {
  if (!sample || !Number.isFinite(sample.alpha) || !(worldUp(sample).z >= minimumUp)) return null;
  // En esta postura el borde superior apunta al rumbo α + 90°.
  return wrap(sample.alpha + 90);
}

export function calibrateCabin(samples) {
  if (samples.length < 5 || samples.at(-1).time - samples[0].time < 350) return null;
  const headings = samples.map(sample => flatCabinHeading(sample, 0.90));
  if (headings.some(heading => heading === null)) return null;
  const offsets = headings.map(heading => wrap(heading - headings[0]));
  if (Math.max(...offsets) - Math.min(...offsets) > 5) return null;
  return {alpha: wrap(headings[0] + offsets.reduce((sum, value) => sum + value, 0) / offsets.length)};
}

export function cabinOrientation(sample, neutral, previous, active) {
  const heading = flatCabinHeading(sample);
  if (heading === null) return {filtered: {}, key: "conflict"};

  const offset = wrap(neutral.alpha - heading);
  const prior = previous?.alpha ?? offset;
  const alpha = Math.abs(offset) <= 3 ? offset : wrap(prior + 0.44 * wrap(offset - prior));
  const key = alpha > 0 ? "cabinRight" : "cabinLeft";
  const threshold = settings.yawThreshold - (active === key ? settings.hysteresis : 0);
  return {filtered: {alpha}, key: Math.abs(alpha) >= threshold ? key : "stop"};
}
