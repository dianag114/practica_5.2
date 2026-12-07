import {settings, remote, labels, gestures} from "./config.js";
import {SensorManager} from "./sensor-manager.js";
import {calibrate, orientation} from "./orientation-engine.js";
import {ShakeEngine, verticalAcceleration} from "./shake-engine.js";
import {CommandController} from "./command-controller.js";
import {ApiClient, secureUrl} from "./api-client.js";
import {connectSocket} from "./ws-client.js";
import {byId, icon, write, log, initReadings, showReadings} from "./ui.js";
import {createSimulator} from "./simulator.js";

let sample, motion, neutral, filtered, api, socket;
let catalog = new Map();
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
let simulationMove = null;
let touchActive = null;
const simulator = createSimulator(byId("simulator-canvas"));

const sensor = new SensorManager(value => {
  sample = value;
  if (value) samples = [...samples.filter(item => value.time - item.time <= settings.neutralTime), value];
  else samples = [];
}, value => {
  motion = value;
  if (!neutral || !latest(value.time) || !value.linear) return;
  const vertical = verticalAcceleration(value.linear, sample) * settings.signs.vertical;
  const result = shake.update(vertical, value.time);
  if (result.busy && control.armed && control.active !== "stop") release("Sacudida durante otro movimiento");
  if (result.busy || result.expired || result.key) neutralSince = null;
  if (result.key && control.armed && currentPose() === "stop") {
    shaken = result.key;
    pulseUntil = value.time + settings.pulse;
    control.update(shaken, value.time, true);
  }
});

const name = key => labels[key] ?? catalog.get(Number(key)) ?? key;
const control = new CommandController({
  stability: settings.stability,
  onState(state, reason) {
    write("state", state);
    byId("state").dataset.state = state;
    if (state === "DESARMADO" || state === "ERROR") {
      held = false;
      byId("enable").classList.remove("is-held");
    }
    if (reason) log(reason);
  },
  async send(key, current) {
    write("requested", name(key));
    if (key === "stop") simulator.stop();
    if (mode === "LOCAL") {
      if (key !== "stop") simulator.run(key);
      write("http", "Modo local");
      log("Simulación · " + name(key));
      return;
    }
    if (!api) throw new Error("REST sin sesión.");
    write("http", "En espera");
    try {
      const {status} = await api.send(key);
      if (current()) {
        write("http", "HTTP " + status);
        log("REST · " + name(key) + " · HTTP " + status);
      }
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
  release("Cambio de entrada");
  sample = motion = neutral = filtered = null;
  samples = [];
  neutralSince = null;
  shake = new ShakeEngine();
  write("calibration", "Postura sin calibrar");
  write("gesture", "—");
}

function arm() {
  const now = performance.now();
  if (mode === "REMOTO" && (!wsReady || !byId("hardware-off").checked)) {
    return log("Se requiere WSS activo y confirmar que el vehículo está desconectado.");
  }
  if (input !== "sensor" || !neutral || !latest(now) || neutralSince === null ||
      now - neutralSince < settings.stability || shake.phase) {
    return log("Calibra y mantén el teléfono en neutral antes de habilitar.");
  }
  held = control.start();
  byId("enable").classList.toggle("is-held", held);
}

function release(reason, force = false) {
  held = false;
  shaken = touchActive = simulationMove = null;
  pulseUntil = 0;
  control.stop(reason, force);
}

function tick() {
  const now = performance.now();
  if (input === "sim") {
    if (simulationMove && now >= pulseUntil) {
      release("Fin de la prueba local");
      write("gesture", "Neutral");
    }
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
  write("gesture", key === "conflict" ? "Conflicto" : name(shaken ?? touchActive ?? key));
  if (!held || !control.armed) return;
  if (shaken || touchActive) {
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
  control.update(key, now);
}

function pulse(key) {
  const now = performance.now();
  pulseUntil = now + settings.pulse;
  write("gesture", name(key));
  control.update(key, now, true);
}

initReadings();
const gestureIcons = {
  forward: "arrow-up", reverse: "arrow-down", left: "arrow-left", right: "arrow-right",
  cabinLeft: "rotate-ccw", cabinRight: "rotate-cw", up: "chevrons-up", down: "chevrons-down", stop: "octagon"
};
for (const [key, movement, axis] of gestures) {
  const card = document.createElement("article");
  card.className = "gesture-card";
  const mark = document.createElement("span");
  mark.className = "gesture-icon";
  mark.append(icon(gestureIcons[key]));
  const caption = document.createElement("div");
  const title = document.createElement("b");
  title.textContent = name(key);
  const detail = document.createElement("small");
  detail.textContent = movement + " · " + axis;
  caption.append(title, detail);
  card.append(mark, caption);
  byId("gestures").append(card);

  if (key === "stop") continue;
  const trial = document.createElement("button");
  trial.type = "button";
  trial.className = "button secondary";
  trial.append(icon(gestureIcons[key]), name(key));
  trial.onclick = () => {
    if (input !== "sim" || mode !== "LOCAL" || !control.start()) return;
    simulationMove = key;
    pulse(key);
  };
  byId("sim-actions").append(trial);
}
byId("activate").onclick = async () => {
  resetInput();
  input = "off";
  sensor.stop();
  byId("sim").hidden = true;
  byId("enable").disabled = true;
  byId("simulate").disabled = byId("activate").disabled = true;
  write("sensor", "Solicitando acceso a los sensores…");
  try {
    await sensor.start();
    input = "sensor";
    byId("enable").disabled = false;
    byId("calibrate").disabled = false;
    byId("deactivate").disabled = false;
  } catch (error) {
    write("sensor", error.message);
    byId("activate").disabled = false;
  } finally {
    byId("simulate").disabled = false;
  }
};
function deactivateSensors() {
  sensor.stop();
  byId("sim").hidden = true;
  input = "off";
  resetInput();
  showReadings();
  byId("enable").disabled = true;
  write("sensor", "Sensores apagados");
  byId("activate").disabled = false;
  byId("deactivate").disabled = byId("calibrate").disabled = true;
}
byId("deactivate").onclick = deactivateSensors;
byId("calibrate").onclick = () => {
  release("Calibración");
  filtered = null;
  neutralSince = null;
  neutral = latest(performance.now()) ? calibrate(samples) : null;
  const message = neutral ? "Postura neutral guardada" : "Sostén el teléfono quieto y en vertical antes de calibrar";
  write("calibration", message);
  log(message);
};
byId("simulate").onclick = () => {
  if (mode !== "LOCAL") return log("Vuelve a modo local antes de simular.");
  if (input === "sim") {
    deactivateSensors();
    return;
  }
  deactivateSensors();
  input = "sim";
  byId("sim").hidden = false;
  write("sensor", "Simulación local · Sin lecturas del teléfono");
};
const enable = byId("enable");
enable.disabled = true;
enable.onpointerdown = event => {
  if (!event.isPrimary || event.button !== 0) return;
  enable.setPointerCapture(event.pointerId);
  arm();
};
enable.onpointerup = enable.onpointercancel = enable.onlostpointercapture = () => {
  if (held) release("Habilitación liberada");
};
enable.onkeydown = event => {
  if (event.code !== "Space" && event.code !== "Enter") return;
  event.preventDefault();
  if (!event.repeat) arm();
};
enable.onkeyup = event => {
  if ((event.code === "Space" || event.code === "Enter") && held) release("Habilitación liberada");
};
enable.onblur = () => { if (held) release("Habilitación sin foco"); };
byId("stop").onclick = () => release("DETENER manual", true);
byId("clear-log").onclick = () => byId("log").replaceChildren();
byId("reset-simulator").onclick = () => {
  if (control.armed) release("Reinicio del simulador");
  simulator.reset();
};
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !event.repeat) byId("stop").click();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && control.armed) release("Pantalla oculta");
});
window.addEventListener("blur", () => { if (control.armed) release("Ventana sin foco"); });
window.addEventListener("offline", () => { if (mode === "REMOTO") release("Red desconectada"); });
window.screen.orientation?.addEventListener("change", () => {
  if (input === "sensor") resetInput();
});
setInterval(tick, 45);

function updateMode(next) {
  mode = next;
  write("mode", next);
}

const movementKeys = Object.keys(labels).filter(key => key !== "stop");
const form = byId("session");
const connect = byId("connect");

function clearCatalog() {
  api = null;
  catalog.clear();
  byId("mapping").replaceChildren();
  byId("touch").hidden = true;
  byId("extra-command").replaceChildren();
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
  if (mode !== "LOCAL" || remoteConnection || control.pending) return;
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
    if (!token && Boolean(email) !== Boolean(password)) {
      throw new Error("Completa el correo y la contraseña para iniciar sesión.");
    }
    if (email && password && !token) await client.login(email, password);
    await client.request(remote.vehiclePath);
    const commands = await client.catalog();
    if (id !== session) return;
    api = client;
    catalog = commands;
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

let reconnectTimer = null;
let remoteConnection = null;

function tearDownSocket() {
  remoteConnection = null;
  window.clearTimeout(reconnectTimer);
  reconnectTimer = null;
  socket?.close();
  socket = null;
  wsReady = false;
}

function updateExtraCommands(codes) {
  const select = byId("extra-command");
  select.replaceChildren();
  const mapped = new Set(Object.values(codes));
  for (const [id, label] of catalog) {
    if (!mapped.has(id)) select.add(new Option(label, id));
  }
  byId("touch").hidden = !select.options.length;
}

function triggerExtra() {
  const key = byId("extra-command").value;
  if (!held || !control.armed || touchActive || shaken ||
      control.active !== "stop" || currentPose() !== "stop" || !catalog.has(Number(key))) return;
  touchActive = key;
  api.config.codes[key] = Number(key);
  pulse(key);
}

byId("extra-trigger").onpointerdown = event => {
  if (!held || event.button !== 0) return;
  event.preventDefault();
  triggerExtra();
};
byId("extra-trigger").onclick = triggerExtra;

function startSocket(connection) {
  if (remoteConnection !== connection) return;
  const {client, config, codes} = connection;
  const down = reason => {
    if (remoteConnection !== connection) return;
    socket = null;
    wsReady = false;
    if (mode === "REMOTO") release(reason);
    log(reason);
    const delay = settings.reconnectDelays[connection.attempt++];
    if (delay !== undefined && byId("hardware-off").checked) {
      write("wss", "Reconectando");
      reconnectTimer = window.setTimeout(() => startSocket(connection), delay);
    } else {
      tearDownSocket();
      write("wss", "Desconectado");
      connect.disabled = mode !== "LOCAL";
    }
  };

  try {
    socket = connectSocket(config, client.token, {
      ready() {
        if (remoteConnection !== connection) return;
        wsReady = true;
        connection.attempt = 0;
        client.config.codes = {...codes};
        release("Sesión WSS establecida. Habilita de nuevo desde neutral.");
        if (input === "sim") deactivateSensors();
        write("wss", "Conectado");
        updateMode("REMOTO");
        updateExtraCommands(codes);
      },
      down,
      message(data) {
        if (remoteConnection !== connection || !wsReady) return;
        const reportedVehicle = data.id_vehiculo ?? data.vehicle_id;
        if (reportedVehicle !== undefined && Number(reportedVehicle) !== client.config.vehicleId) return;
        const text = JSON.stringify(data, (key, value) =>
          /token|password|secret|authorization/i.test(key) ? undefined : value);
        write("event", text.slice(0, 900));
        log("WSS · evento recibido" + (typeof data.tipo === "string" ? " · " + data.tipo.slice(0, 70) : ""));
      }
    });
  } catch (error) {
    down(error.message);
  }
}

connect.onclick = () => {
  if (!api || remoteConnection || mode !== "LOCAL" || control.pending) return;
  if (!byId("hardware-off").checked) return log("Confirma que el vehículo físico está desconectado.");
  const codes = Object.fromEntries(movementKeys.map(key => [key, Number(byId("command-" + key).value)]));
  if (Object.values(codes).some(id => !catalog.has(id)) || new Set(Object.values(codes)).size !== movementKeys.length) {
    return log("Selecciona ocho comandos distintos del catálogo.");
  }
  try {
    const wss = byId("socketUrl").value.trim();
    if (!wss) throw new Error("Escribe la URL WSS confirmada por el servidor.");
    secureUrl(wss.replaceAll("{vehicleId}", String(api.config.vehicleId)), "wss:");
    const raw = byId("socketMessage").value.trim();
    const message = raw ? JSON.parse(raw) : null;
    if (raw && (!message || Array.isArray(message) || typeof message !== "object")) {
      throw new Error("El mensaje inicial debe ser un objeto JSON.");
    }
    const tokenField = Object.entries(message ?? {}).find(([, value]) => value === "{token}")?.[0];
    const readyField = byId("readyField").value.trim();
    const readyValue = byId("readyValue").value.trim();
    if (Boolean(readyField) !== Boolean(readyValue) || (message && !readyField)) {
      throw new Error("Completa el campo y valor de confirmación de sesión WSS.");
    }
    if (tokenField && !api.token) throw new Error("El mensaje WSS requiere un token temporal.");
    const config = {...api.config, wss,
      wsAuthMessage: message, wsTokenField: tokenField, wsReadyField: readyField, wsReadyValue: readyValue};
    connect.disabled = true;
    write("wss", "Conectando");
    release("Preparando modo remoto");
    remoteConnection = {client: api, config, codes, attempt: 0};
    startSocket(remoteConnection);
    byId("socketMessage").value = "";
  } catch (error) {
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
  tearDownSocket();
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

byId("hardware-off").onchange = () => {
  if (!byId("hardware-off").checked && remoteConnection) byId("local").click();
};
window.addEventListener("pagehide", () => {
  if (control.armed) release("Página cerrada");
  sensor.stop();
  tearDownSocket();
});
window.lucide?.createIcons();
log("Modo local listo. Activa los sensores o selecciona la simulación de escritorio.");
