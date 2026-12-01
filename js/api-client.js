export function secureUrl(value, protocol) {
  const url = new URL(value);
  if (url.protocol !== protocol || url.username || url.password || url.hash) {
    throw new Error("Comprueba el protocolo y la URL del servidor.");
  }
  return url;
}

export class ApiClient {
  constructor(config, token) {
    this.config = config;
    this.base = secureUrl(config.https, "https:");
    this.token = token;
  }

  async request(path, options = {}) {
    if (!path?.startsWith("/") || path.startsWith("//")) throw new Error("Ruta REST pendiente de configurar.");
    const url = new URL(path.replaceAll("{vehicleId}", encodeURIComponent(this.config.vehicleId)), this.base);
    if (url.origin !== this.base.origin) throw new Error("Origen REST incorrecto.");
    const headers = new Headers(options.headers);
    if (this.token) {
      headers.set("Authorization", "Bearer " + this.token);
    }
    const response = await fetch(url, {
      ...options, headers, credentials: "include", redirect: "error",
      signal: AbortSignal.timeout(5000)
    });
    const body = await response.text();
    let data = null;
    try { data = JSON.parse(body); } catch { /* Algunas respuestas no traen JSON. */ }
    if (!response.ok) {
      const detail = typeof data?.detail === "string" ? " · " + data.detail : "";
      throw new Error("REST HTTP " + response.status + detail);
    }
    return {status: response.status, data};
  }

  async login(email, password) {
    const {data} = await this.request("/api/auth/login", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({email, password})
    });
    const token = data?.access_token ?? data?.token;
    if (typeof token === "string" && token) this.token = token;
    await this.request("/api/me");
  }

  async catalog() {
    const {data} = await this.request(this.config.catalogPath);
    const rows = Array.isArray(data) ? data : data?.comandos ?? data?.items ?? data?.data;
    if (!Array.isArray(rows)) throw new Error("El esquema del catálogo no coincide con el esperado.");
    return new Map(rows.filter(row => row.activo !== false && row.activo !== 0 &&
      Number.isSafeInteger(row.id_comando) && row.id_comando > 0 && typeof row.nombre === "string")
      .map(row => [row.id_comando, row.nombre]));
  }

  send(key) {
    if (key === "stop") return this.request(this.config.stopPath, {method: "POST"});
    const id = this.config.codes[key];
    if (!id) throw new Error("Movimiento sin ID de catálogo confirmado.");
    return this.request(this.config.motionPath, {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({id_comando: id, origen: "MANUAL"})
    });
  }
}
