export function verticalAcceleration({x, y, z}, {beta, gamma}) {
  const b = beta * Math.PI / 180;
  const g = gamma * Math.PI / 180;
  return -x * Math.cos(b) * Math.sin(g) + y * Math.sin(b) + z * Math.cos(b) * Math.cos(g);
}

export class ShakeEngine {
  phase = null;
  blockedUntil = 0;

  update(value, time) {
    if (time < this.blockedUntil) return {busy: false};
    if (this.phase && time - this.phase.time > 300) {
      this.phase = null;
      this.blockedUntil = time + 800;
      return {busy: false, expired: true};
    }
    if (Math.abs(value) < 5) return {busy: Boolean(this.phase)};
    const sign = Math.sign(value);
    if (!this.phase) {
      this.phase = {sign, time};
      return {busy: true};
    }
    if (sign === this.phase.sign || time - this.phase.time < 100) return {busy: true};
    this.phase = null;
    this.blockedUntil = time + 800;
    return {busy: false, key: sign < 0 ? "up" : "down"};
  }
}
