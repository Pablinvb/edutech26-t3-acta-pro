import { test } from "node:test";
import assert from "node:assert/strict";
import { idsFromCli, validCloudImport, grabacionesDelCli } from "../../scripts/plaud-cloud-parse.mjs";

const valid = { meetingId: "b0354f61-2623-447c-b1e3-39cde761da78",
  fileId: "f_01a1f725f3227b52a983961e69f119c5", seconds: 15.68,
  confirmedConsent: true };

test("solo extrae identificadores y elimina duplicados", () => {
  const list = idsFromCli("Juan secreto f_01a1f725f3227b52a983961e69f119c5\n" +
    "https://example.com/?token=secret\n" +
    "f_01a1f725f3227b52a983961e69f119c5");
  assert.deepEqual(list, [valid.fileId]);
});
test("rechaza IDs inesperados", () => {
  assert.deepEqual(idsFromCli("f_unsafe 88010302 audio text"), []);
});
test("exige consentimiento y duracion real", () => {
  assert.equal(validCloudImport(valid), true);
  assert.equal(validCloudImport({ ...valid, confirmedConsent: false }), false);
  assert.equal(validCloudImport({ ...valid, seconds: 0 }), false);
  assert.equal(validCloudImport({ ...valid, seconds: Infinity }), false);
});
test("rechaza reuniones e IDs mal formados", () => {
  assert.equal(validCloudImport({ ...valid, meetingId: "../admin" }), false);
  assert.equal(validCloudImport({ ...valid, fileId: "f_123" }), false);
});

test("lee filas del formato oficial, conserva datos ausentes y rechaza listados incompletos", () => {
  const fila = (titulo, fecha, duracion) => "  " + valid.fileId + "  " + titulo.padEnd(36) + "  " + fecha.padEnd(12) + "  " + duracion;
  const leer = (...args) => grabacionesDelCli("Files on this page: 1\n" + fila(...args))[0];
  assert.deepEqual(leer("Prueba 🎙", "2026-11-28", "1m05s"), { id: valid.fileId, title: "Prueba 🎙", date: "2026-11-28", seconds: 65 });
  assert.equal(leer("Reunión", "-", "2h05m").seconds, 7500);
  assert.equal(leer("", "-", "-").date, null);
  assert.equal(leer("", "-", "-").seconds, null);
  assert.deepEqual(grabacionesDelCli("Files on this page: 0"), []);
  assert.throws(() => grabacionesDelCli("Files on this page: 1"), /Formato/);
});
