import {test} from "node:test";
import assert from "node:assert/strict";
import {wrap, calibrate, orientation} from "../assets/js/orientation-engine.js";
import {ShakeEngine, verticalAcceleration} from "../assets/js/shake-engine.js";
import {CommandController} from "../assets/js/command-controller.js";
import {secureUrl} from "../assets/js/api-client.js";

const neutral = {alpha: 359, beta: 0, gamma: 0};
const signs = {alpha: 1, beta: 1, gamma: 1};
test("calibra cruzando 359/0 y rechaza deriva", () => {
  const samples = [359, 0, 359, 0, 0].map((alpha, i) => ({...neutral, alpha, time: 100 * i}));
  assert.ok(Math.abs(wrap(calibrate(samples).alpha)) < 1);
  samples[3].beta = 12;
  assert.equal(calibrate(samples), null);
});
test("distingue neutral, umbral, histéresis y conflicto", () => {
  const pose = (beta, gamma, active) => orientation({alpha: 0, beta, gamma}, neutral, null, active, signs).key;
  assert.equal(pose(9, 0), "stop");
  assert.equal(pose(10, 0), "forward");
  assert.equal(pose(8, 0, "forward"), "forward");
  assert.equal(pose(20, 20), "conflict");
});
test("proyecta el eje vertical según la orientación", () => {
  assert.ok(Math.abs(verticalAcceleration({x: 0, y: 7, z: 0}, {beta: 90, gamma: 0}) - 7) < 1e-8);
});
test("reconoce sacudidas en ambas direcciones sin duplicar el frenado", () => {
  for (const [value, key] of [[6, "up"], [-6, "down"]]) {
    const shake = new ShakeEngine();
    assert.equal(shake.update(value, 0).busy, true);
    assert.equal(shake.update(-value, 70).key, undefined);
    assert.equal(shake.update(-value, 130).key, key);
    assert.equal(shake.update(value, 200).key, undefined);
  }
});
test("una sacudida incompleta expira", () => {
  const shake = new ShakeEngine();
  shake.update(6, 0);
  assert.equal(shake.update(-6, 301).expired, true);
});
test("espera estabilidad y no reenvía el mismo movimiento", async () => {
  const sent = [];
  const controller = new CommandController({send: async key => sent.push(key), onState() {}, stability: 250});
  controller.start();
  await controller.update("forward", 0);
  await controller.update("forward", 249);
  assert.deepEqual(sent, []);
  await controller.update("forward", 250);
  await controller.update("forward", 500);
  assert.deepEqual(sent, ["forward"]);
});
test("liberar durante REST invalida la respuesta y emite un STOP sin cola de movimientos", async () => {
  const sent = [];
  let finish, isCurrent;
  const controller = new CommandController({
    send(key, current) {
      sent.push(key);
      if (key === "forward") {
        isCurrent = current;
        return new Promise(resolve => { finish = resolve; });
      }
    },
    onState() {}, stability: 250
  });
  controller.start();
  const moving = controller.update("forward", 0, true);
  controller.stop("Liberado");
  assert.equal(isCurrent(), false);
  assert.equal(controller.start(), false);
  await controller.update("left", 500, true);
  finish();
  await moving;
  assert.deepEqual(sent, ["forward", "stop"]);
});
test("rechaza transporte inseguro en la integración", () => {
  assert.throws(() => secureUrl("ws://example.com/socket", "wss:"));
  assert.equal(secureUrl("wss://example.com/socket", "wss:").pathname, "/socket");
});

test("neutral y conflicto desarman sin repetir movimientos o STOP", async () => {
  const sent = [];
  const controller = new CommandController({send: async key => sent.push(key), onState() {}, stability: 250});
  controller.start();
  await controller.update("left", 0, true);
  await controller.update("stop", 300);
  await controller.update("left", 900, true);
  assert.deepEqual(sent, ["left", "stop"]);
  controller.start();
  await controller.update("conflict", 1000);
  assert.equal(controller.armed, false);
  assert.deepEqual(sent, ["left", "stop"]);
});
