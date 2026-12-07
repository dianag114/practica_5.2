export const wrap = degrees => ((degrees + 180) % 360 + 360) % 360 - 180;
export const axes = ["alpha", "beta", "gamma"];

export function calibrate(samples) {
  const first = samples[0];
  if (samples.length < 5 || samples.at(-1).time - first.time < 350) return null;
  const neutral = {};
  for (const axis of axes) {
    const offsets = samples.map(sample => wrap(sample[axis] - first[axis]));
    if (Math.max(...offsets) - Math.min(...offsets) > 5) return null;
    neutral[axis] = first[axis] + offsets.reduce((sum, value) => sum + value, 0) / offsets.length;
  }
  return neutral;
}

export function orientation(sample, neutral, previous, active, signs) {
  const definitions = [
    ["alpha", 15, "cabinRight", "cabinLeft"],
    ["beta", 10, "forward", "reverse"],
    ["gamma", 10, "right", "left"]
  ];
  const filtered = {};
  const candidates = [];
  for (const [axis, threshold, positive, negative] of definitions) {
    const value = wrap(sample[axis] - neutral[axis]) * signs[axis];
    const prior = previous?.[axis] ?? value;
    filtered[axis] = wrap(prior + 0.3 * wrap(value - prior));
    const key = filtered[axis] >= 0 ? positive : negative;
    if (Math.abs(filtered[axis]) >= threshold - (active === key ? 3 : 0)) candidates.push(key);
  }
  return {filtered, key: candidates.length > 1 ? "conflict" : candidates[0] ?? "stop"};
}
