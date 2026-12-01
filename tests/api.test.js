import test from "node:test";
import assert from "node:assert/strict";
import {ApiClient} from "../js/api-client.js";
import {remote, gestures} from "../js/config.js";
import {orientation} from "../js/orientation-engine.js";

test("envía IDs reales de catálogo y detiene por la ruta propia de EC2", async t => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push({url, options});
    return Response.json([{id_comando: 12, nombre: "AVANZAR", activo: 1},
      {id_comando: 42, nombre: "Inactivo", activo: 0}]);
  });
  const client = new ApiClient({...remote, https: "https://api.example.test", vehicleId: 3,
    codes: {forward: 12}}, "test-token");
  assert.deepEqual([...await client.catalog()], [[12, "AVANZAR"]]);
  await client.send("forward");
  await client.send("stop");
  assert.deepEqual(requests.map(row => row.url.pathname), [
    "/api/vehiculos/3/comandos", "/api/v1/vehiculos/3/mover", "/api/v1/vehiculos/3/detener"
  ]);
  assert.deepEqual(JSON.parse(requests[1].options.body), {id_comando: 12, origen: "MANUAL"});
  assert.equal(requests[1].options.headers.get("Authorization"), "Bearer test-token");
  assert.equal(requests[1].options.credentials, "include");
  assert.equal(requests[2].options.body, undefined);
});

test("muestra la causa del 403 de login", async t => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({detail: "Origen no autorizado"}, {status: 403}));
  const client = new ApiClient({...remote, https: "https://api.example.test", vehicleId: 3});
  await assert.rejects(client.login("test@example.test", "example"), /403 · Origen no autorizado/);
});

test("el mapeo sensorial cubre las seis direcciones, dos sacudidas y neutral", () => {
  const neutral = {alpha: 0, beta: 0, gamma: 0};
  const cases = [
    [{beta: 30}, "forward"], [{beta: -30}, "reverse"],
    [{gamma: -30}, "left"], [{gamma: 30}, "right"],
    [{alpha: -30}, "cabinLeft"], [{alpha: 30}, "cabinRight"], [{}, "stop"]
  ];
  for (const [offset, key] of cases) {
    assert.equal(orientation({...neutral, ...offset}, neutral, null, "stop",
      {alpha: 1, beta: 1, gamma: 1}).key, key);
  }
  assert.deepEqual(gestures.map(row => row[0]), [...cases.slice(0, 6).map(row => row[1]), "up", "down", "stop"]);
});
