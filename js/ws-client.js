import {secureUrl} from "./api-client.js";

export function connectSocket(config, token, handlers) {
  const url = secureUrl(config.wss.replaceAll("{vehicleId}", encodeURIComponent(config.vehicleId)), "wss:");
  if (url.search) throw new Error("Configura WSS sin credenciales ni parámetros en la URL.");
  if (![ "none", "json" ].includes(config.wsAuth)) throw new Error("Autenticación WSS pendiente.");
  if (config.wsAuth === "json" && ((config.wsTokenField && !token) || !config.wsReadyField || !config.wsReadyValue)) {
    throw new Error("Faltan el token de sesión o el contrato de autenticación WSS.");
  }
  const socket = new WebSocket(url);
  let ready = false;
  const timer = setTimeout(() => {
    if (!ready) {
      handlers.down("Tiempo de conexión o autenticación agotado");
      socket.close();
    }
  }, 5000);
  const confirm = () => {
    ready = true;
    clearTimeout(timer);
    handlers.ready();
  };
  socket.addEventListener("open", () => {
    if (config.wsAuth === "none" && !config.wsReadyField) confirm();
    else if (config.wsAuth === "json") {
      const message = {...config.wsAuthMessage};
      if (config.wsTokenField) message[config.wsTokenField] = token;
      socket.send(JSON.stringify(message));
    }
  });
  socket.addEventListener("message", event => {
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    if (!ready) {
      if (Object.hasOwn(message ?? {}, config.wsReadyField) && String(message[config.wsReadyField]) === config.wsReadyValue) confirm();
      return;
    }
    handlers.message(message);
  });
  socket.addEventListener("error", () => handlers.down("Falló el transporte WSS"));
  socket.addEventListener("close", event => {
    clearTimeout(timer);
    handlers.down("WSS cerrado (" + event.code + ")");
  });
  return socket;
}
