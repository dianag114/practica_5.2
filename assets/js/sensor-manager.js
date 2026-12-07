const xyz = sample => ["x", "y", "z"].every(axis => Number.isFinite(sample?.[axis]))
  ? {x: sample.x, y: sample.y, z: sample.z} : null;

export class SensorManager {
  constructor(onOrientation, onMotion) {
    this.orientation = event => {
      const {alpha, beta, gamma} = event;
      const valid = [alpha, beta, gamma].every(Number.isFinite) &&
        alpha >= 0 && alpha <= 360 && Math.abs(beta) <= 180 && Math.abs(gamma) <= 90;
      onOrientation(valid
        ? {alpha, beta, gamma, time: performance.now()} : null);
    };
    this.motion = event => onMotion({
      linear: xyz(event.acceleration), gravity: xyz(event.accelerationIncludingGravity),
      time: performance.now()
    });
  }

  async start() {
    if (!window.isSecureContext) throw new Error("Abre la página mediante HTTPS.");
    const types = [window.DeviceOrientationEvent, window.DeviceMotionEvent];
    if (types.some(type => !type)) throw new Error("Sensores no disponibles en este navegador.");
    const permissions = await Promise.all(types.map(type => typeof type.requestPermission === "function"
      ? type.requestPermission() : "granted"));
    if (permissions.some(permission => permission !== "granted")) throw new Error("Permiso de sensores denegado.");
    window.addEventListener("deviceorientation", this.orientation);
    window.addEventListener("devicemotion", this.motion);
  }

  stop() {
    window.removeEventListener("deviceorientation", this.orientation);
    window.removeEventListener("devicemotion", this.motion);
  }
}
