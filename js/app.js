import {settings, remote, labels, gestures} from "./config.js";
import {SensorManager} from "./sensor-manager.js";
import {calibrate, orientation} from "./orientation-engine.js";
import {ShakeEngine, verticalAcceleration} from "./shake-engine.js";
import {CommandController} from "./command-controller.js";
import {ApiClient} from "./api-client.js";
import {connectSocket} from "./ws-client.js";
import {byId, write, log, initReadings, showReadings} from "./ui.js";

let sample, motion, neutral, filtered, api, socket;
let samples = [];
let input = "off";
let mode = "LOCAL";
let wsReady = false;
let session = 0;
let held = false;
let pulseUntil = 0;
let neutralSince = null;
let shaken = null;
let shake = new ShakeEngine();

const sensor = new SensorManager(value => {
  sample = value;
  if (value) samples = [...samples.filter(item => value.time - item.time <= settings.neutralTime), value];
  else samples = [];
}, value => {
  motion = value;
  if (!neutral || !latest(value.time) || !value.linear) return;
  const vertical = verticalAcceleration(value.linear, sample) * settings.signs.vertical;
  const result = shake.update(vertical, value.time);
  if (result.busy && control.armed && control.active !== "stop") control.stop("Sacudida durante otro movimiento");
  if (result.busy || result.expired || result.key) neutralSince = null;
  if (result.key && control.armed && currentPose() === "stop") {
    shaken = result.key;
    pulseUntil = value.time + settings.pulse;
    control.update(shaken, value.time, true);
  }
});

const name = key => labels[key] ?? remote.touch.find(item => item.key === key)?.label ?? key;
const control = new CommandController({
  stability: settings.stability,
  onState(state, reason) {
    write("state", state);
    if (reason) log(reason);
  },
  async send(key, current) {
    write("requested", name(key));
    if (mode === "LOCAL") {
      write("http", "Simulación local");
      log("Simulación · " + name(key));
      return;
    }
    if (!api) throw new Error("REST sin sesión.");
    write("http", "En espera");
    try {
      const {status} = await api.send(key);
      if (current()) write("http", "HTTP " + status);
      log("REST · " + name(key) + " · HTTP " + status);
    } catch (error) {
      if (current()) write("http", error.message);
      throw error;
    }
  }
});

function portrait() {
  return !(window.screen.orientation?.type?.startsWith("landscape") ||
    Math.abs(Number(window.orientation)) === 90);
}

function latest(now) {
  return Boolean(sample && motion && now - sample.time < settings.freshness &&
    now - motion.time < settings.freshness && (motion.linear || motion.gravity) && portrait());
}

function currentPose() {
  if (!sample || !neutral) return "conflict";
  const result = orientation(sample, neutral, filtered, control.active, settings.signs);
  filtered = result.filtered;
  return result.key;
}

function resetInput() {
  control.stop("Cambio de entrada");
  sample = motion = neutral = filtered = null;
  samples = [];
  neutralSince = null;
  shake = new ShakeEngine();
  shaken = null;
  pulseUntil = 0;
}

function arm() {
  const now = performance.now();
  if (mode === "REMOTO" && (!wsReady || input !== "sensor")) return log("Se requieren los sensores reales y una sesión WSS activa.");
  if (input !== "sim" && (!neutral || !latest(now) || neutralSince === null ||
      now - neutralSince < settings.stability || shake.phase)) {
    return log("Calibra y mantén el teléfono en neutral antes de habilitar.");
  }
  if (input === "sim" && byId("preset").value !== "stop") return log("Selecciona DETENER antes de habilitar.");
  held = control.start();
}

function release(reason) {
  held = false;
  shaken = touchActive = null;
  pulseUntil = 0;
  control.stop(reason);
}

function tick() {
  const now = performance.now();
  if (input === "sim") {
    const key = byId("preset").value;
    write("gesture", name(key));
    if (held) control.update(key, now);
    return;
  }
  if (input !== "sensor") return;
  const fresh = latest(now);
  showReadings(fresh ? sample : null, fresh ? motion : null, fresh ? filtered : null);
  write("sensor", fresh
    ? (motion.linear ? "Lecturas activas" : "Lecturas activas · Sacudidas deshabilitadas sin aceleración lineal")
    : "Sin lecturas recientes. Mantén el teléfono en vertical.");
  if (!fresh) {
    neutralSince = null;
    if (control.armed) release("Lecturas inválidas, atrasadas o pantalla horizontal");
    return;
  }
  if (!neutral) return;
  const key = currentPose();
  if (key === "stop" && !shake.phase && !shaken) neutralSince ??= now;
  else neutralSince = null;
  write("gesture", key === "conflict" ? "Conflicto" : name(shaken ?? key));
  if (!held || !control.armed) return;
  if (shaken) {
    if (now >= pulseUntil || key !== "stop") release("Fin de pulso o cambio de postura");
    return;
  }
  if (shake.phase) {
    if (now - shake.phase.time > 300) {
      shake.update(0, now);
      release("Sacudida incompleta");
    }
    return;
  }
  if (touchActive && key !== "stop") return release("Conflicto entre gesto y control táctil");
  control.update(touchActive ?? key, now);
}

let touchActive = null;
for (const item of remote.touch) {
  const button = document.createElement("button");
  button.textContent = item.label;
  button.addEventListener("click", () => {
    if (!control.armed || touchActive || currentPose() !== "stop") return;
    touchActive = item.key;
    control.update(item.key, performance.now(), true);
    setTimeout(() => {
      if (touchActive === item.key) {
        touchActive = null;
        release("Fin del mando táctil");
      }
    }, settings.pulse);
  });
  byId("touch").append(button);
}

initReadings();
for (const key of ["stop", ...Object.keys(labels).filter(key => key !== "stop")]) {
  byId("preset").add(new Option(name(key), key));
}
byId("activate").onclick = async () => {
  resetInput();
  input = "off";
  sensor.stop();
  byId("sim").hidden = true;
  byId("activate").disabled = true;
  try {
    await sensor.start();
    input = "sensor";
    byId("calibrate").disabled = false;
    byId("deactivate").disabled = false;
  } catch (error) {
    write("sensor", error.message);
    byId("activate").disabled = false;
  }
};
byId("deactivate").onclick = () => {
  sensor.stop();
  input = "off";
  resetInput();
  showReadings();
  write("sensor", "Sensores apagados");
  byId("activate").disabled = false;
  byId("deactivate").disabled = byId("calibrate").disabled = true;
};
byId("calibrate").onclick = () => {
  release("Calibración");
  filtered = null;
  neutralSince = null;
  neutral = latest(performance.now()) ? calibrate(samples) : null;
  log(neutral ? "Posición neutral guardada" : "Sostén el teléfono quieto y en vertical antes de calibrar");
};
byId("simulate").onclick = () => {
  if (mode !== "LOCAL") return log("Vuelve a modo local antes de simular.");
  byId("deactivate").click();
  input = "sim";
  byId("sim").hidden = false;
  byId("preset").value = "stop";
  write("sensor", "Simulación local · Sin lecturas del teléfono");
};
const enable = byId("enable");
enable.onpointerdown = event => {
  if (!event.isPrimary || event.button !== 0) return;
  enable.setPointerCapture(event.pointerId);
  arm();
};
enable.onpointerup = enable.onpointercancel = enable.onlostpointercapture = () => {
  if (held) release("Habilitación liberada");
};
enable.onkeydown = event => {
  if (input === "sim" && /^[0-8]$/.test(event.key)) {
    byId("preset").selectedIndex = Number(event.key);
    event.preventDefault();
    return;
  }
  if (event.code !== "Space" && event.code !== "Enter") return;
  event.preventDefault();
  if (!event.repeat) arm();
};
enable.onkeyup = event => {
  if ((event.code === "Space" || event.code === "Enter") && held) release("Habilitación liberada");
};
enable.onblur = () => { if (held) release("Habilitación sin foco"); };
byId("stop").onclick = () => {
  held = false;
  shaken = touchActive = null;
  control.stop("DETENER manual", true);
};
document.addEventListener("visibilitychange", () => {
  if (document.hidden && held) release("Pantalla oculta");
});
window.addEventListener("blur", () => { if (held) release("Ventana sin foco"); });
window.addEventListener("offline", () => { if (mode === "REMOTO") release("Red desconectada"); });
window.screen.orientation?.addEventListener("change", () => {
  if (input === "sensor") resetInput();
});
setInterval(tick, 45);

function updateMode(next) {
  mode = next;
  write("mode", next);
}

const rows = byId("gestures");
for (const [key, movement, axis] of gestures) {
  const row = rows.insertRow();
  for (const value of [movement, labels[key], axis]) row.insertCell().textContent = value;
}

const movementKeys = Object.keys(labels).filter(key => key !== "stop");
const form = byId("session");
const connect = byId("connect");

function clearCatalog() {
  api = null;
  byId("mapping").replaceChildren();
  byId("history").disabled = connect.disabled = true;
}

function showCatalog(catalog) {
  for (const key of movementKeys) {
    const label = document.createElement("label");
    label.textContent = labels[key];
    const select = document.createElement("select");
    select.className = "form-select";
    select.id = "command-" + key;
    select.add(new Option("Selecciona el comando real", ""));
    for (const [id, name] of catalog) select.add(new Option(id + " · " + name, id));
    label.append(select);
    byId("mapping").append(label);
  }
}

form.onsubmit = async event => {
  event.preventDefault();
  if (mode !== "LOCAL" || socket || control.pending) return;
  release("Verificando servidor");
  const id = ++session;
  clearCatalog();
  write("api", "Verificando");
  write("rds", "Sin verificar");
  const password = byId("password").value;
  const token = byId("token").value.trim();
  byId("password").value = byId("token").value = "";
  try {
    const client = new ApiClient({
      ...remote,
      https: byId("https").value.trim(),
      vehicleId: byId("vehicle").valueAsNumber
    }, token);
    const email = byId("email").value.trim();
    if (Boolean(email) !== Boolean(password) && !token && password) {
      throw new Error("Escribe el correo para iniciar sesión.");
    }
    if (email && password && !token) await client.login(email, password);
    await client.request(remote.vehiclePath);
    const catalog = await client.catalog();
    if (id !== session) return;
    api = client;
    showCatalog(catalog);
    write("api", "Catálogo conectado");
    byId("history").disabled = connect.disabled = false;
    try {
      const {data} = await client.request(remote.databasePath);
      if (id === session) {
        const status = data?.estado ?? data?.status ?? data?.rds ?? data?.conectado;
        write("rds", status == null ? "Diagnóstico disponible" : String(status));
      }
    } catch (error) {
      if (id === session) write("rds", error.message);
    }
  } catch (error) {
    if (id !== session) return;
    write("api", "Error");
    log(error.message === "Failed to fetch"
      ? "No se pudo leer la API. Revisa HTTPS, el origen autorizado y la sesión."
      : error.message);
  }
};

connect.onclick = () => {
  if (!api || socket || mode !== "LOCAL" || control.pending) return;
  const codes = Object.fromEntries(movementKeys.map(key => [key, Number(byId("command-" + key).value)]));
  if (Object.values(codes).some(id => !id) || new Set(Object.values(codes)).size !== movementKeys.length) {
    return log("Selecciona ocho comandos reales distintos del catálogo.");
  }
  const id = session;
  const client = api;
  try {
    const defaultWss = new URL("/ws/practica-5-2/" + client.config.vehicleId, client.base);
    defaultWss.protocol = "wss:";
    const customWss = byId("socketUrl").value.trim();
    const wss = customWss || defaultWss.href;
    const raw = byId("socketMessage").value.trim();
    const message = raw ? JSON.parse(raw) : (!customWss && client.token ? {token: "{token}"} : null);
    if (raw && (!message || Array.isArray(message) || typeof message !== "object")) {
      throw new Error("El mensaje inicial debe ser un objeto JSON.");
    }
    const fields = Object.entries(message ?? {});
    const tokenField = fields.find(([, value]) => value === "{token}")?.[0];
    const readyField = byId("readyField").value.trim() || (!customWss ? "tipo" : "");
    const readyValue = byId("readyValue").value.trim() || (!customWss ? "listo" : "");
    if (Boolean(readyField) !== Boolean(readyValue) || (message && !readyField)) {
      throw new Error("Completa el campo y valor de confirmación de sesión WSS.");
    }
    connect.disabled = true;
    write("wss", "Conectando");
    release("Preparando modo remoto");
    socket = connectSocket({
      ...client.config, wss, wsAuth: message ? "json" : "none",
      wsAuthMessage: message, wsTokenField: tokenField, wsReadyField: readyField, wsReadyValue: readyValue
    }, client.token, {
      ready() {
        if (session !== id) return;
        client.config.codes = codes;
        release("Sesión WSS establecida");
        if (input === "sim") byId("deactivate").click();
        wsReady = true;
        write("wss", "Conectado");
        updateMode("REMOTO");
      },
      down(reason) {
        if (session !== id) return;
        wsReady = false;
        write("wss", reason);
        if (mode === "REMOTO") release(reason);
        socket?.close();
        socket = undefined;
        connect.disabled = mode !== "LOCAL";
      },
      message(data) {
        if (session !== id) return;
        write("event", JSON.stringify(data, (key, value) =>
          /token|password|secret|authorization/i.test(key) ? undefined : value).slice(0, 1500));
        if (data?.tipo === "movimiento" && data.id_vehiculo === client.config.vehicleId) {
          log("WSS · " + (data.accion === "detener" ? "DETENER" : "comando " + data.id_comando)
            + " · HTTP " + data.http_status + " · evento " + data.evento_id);
        }
      }
    });
    byId("socketMessage").value = "";
  } catch (error) {
    connect.disabled = false;
    write("wss", "Error de configuración");
    log(error.message);
  }
};

byId("history").onclick = async () => {
  const client = api;
  if (!client) return;
  try {
    const {data} = await client.request(remote.historyPath);
    if (api === client) write("historyResult", JSON.stringify(data, null, 2).slice(0, 5000));
  } catch (error) {
    if (api === client) write("historyResult", error.message);
  }
};

byId("local").onclick = async () => {
  release("Cambio a modo local");
  const id = ++session;
  wsReady = false;
  socket?.close();
  socket = undefined;
  write("wss", "Desconectado");
  byId("local").disabled = true;
  while (control.pending) await new Promise(resolve => setTimeout(resolve, 45));
  if (id !== session) return;
  updateMode("LOCAL");
  clearCatalog();
  write("historyResult", "");
  write("rds", "Sin verificar");
  write("api", "Sin verificar");
  byId("local").disabled = false;
};
