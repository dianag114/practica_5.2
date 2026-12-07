export const settings = {
  freshness: 450,
  stability: 160,
  neutralTime: 540,
  tiltThreshold: 8,
  yawThreshold: 12,
  hysteresis: 2.5,
  pulse: 500,
  reconnectDelays: [1000, 2000, 4000]
};

export const remote = {
  databasePath: "/api/diagnostico/rds",
  vehiclePath: "/api/vehiculos/{vehicleId}",
  catalogPath: "/api/vehiculos/{vehicleId}/comandos",
  historyPath: "/api/vehiculos/{vehicleId}/historial",
  motionPath: "/api/v1/vehiculos/{vehicleId}/mover",
  stopPath: "/api/v1/vehiculos/{vehicleId}/detener"
};

export const labels = {
  forward: "Avanzar", reverse: "Retroceder", left: "Girar orugas a la izquierda",
  right: "Girar orugas a la derecha", cabinLeft: "Girar cabina a la izquierda", cabinRight: "Girar cabina a la derecha",
  up: "Subir pala", down: "Bajar pala", stop: "DETENER"
};

export const gestures = [
  ["forward", "Alejar de ti el borde superior", "Inclinación frontal"],
  ["reverse", "Acercar a ti el borde superior", "Inclinación frontal"],
  ["left", "Inclinar el borde superior a tu izquierda", "Inclinación lateral"],
  ["right", "Inclinar el borde superior a tu derecha", "Inclinación lateral"],
  ["cabinLeft", "Girar hacia la izquierda como al mirar a un lado", "Giro horizontal"],
  ["cabinRight", "Girar hacia la derecha como al mirar a un lado", "Giro horizontal"],
  ["up", "Sacudir hacia arriba", "Aceleración vertical"],
  ["down", "Sacudir hacia abajo", "Aceleración vertical"],
  ["stop", "Volver a la posición neutral", "Posición calibrada"]
];
