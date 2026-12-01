export const settings = {
  freshness: 450,
  stability: 250,
  neutralTime: 450,
  pulse: 500,
  // Ajustar los signos después de la prueba en el teléfono.
  signs: {alpha: 1, beta: 1, gamma: 1, vertical: 1}
};

export const remote = {
  healthPath: "/health",
  databasePath: "/api/diagnostico/rds",
  vehiclePath: "/api/vehiculos/{vehicleId}",
  catalogPath: "/api/vehiculos/{vehicleId}/comandos",
  historyPath: "/api/vehiculos/{vehicleId}/historial",
  motionPath: "/api/v1/vehiculos/{vehicleId}/mover",
  stopPath: "/api/v1/vehiculos/{vehicleId}/detener",
  touch: []
};

export const labels = {
  forward: "Avanzar", reverse: "Retroceder", left: "Girar orugas a la izquierda",
  right: "Girar orugas a la derecha", cabinLeft: "Girar cabina a la izquierda", cabinRight: "Girar cabina a la derecha",
  up: "Subir pala", down: "Bajar pala", stop: "DETENER"
};

export const gestures = [
  ["forward", "Inclinar hacia adelante", "β"],
  ["reverse", "Inclinar hacia atrás", "β"],
  ["left", "Inclinar a la izquierda", "γ"],
  ["right", "Inclinar a la derecha", "γ"],
  ["cabinLeft", "Rotar a la izquierda", "α"],
  ["cabinRight", "Rotar a la derecha", "α"],
  ["up", "Sacudir hacia arriba", "Aceleración vertical"],
  ["down", "Sacudir hacia abajo", "Aceleración vertical"],
  ["stop", "Volver a la posición neutral", "Posición calibrada"]
];
