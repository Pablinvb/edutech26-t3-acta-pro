import { test } from "node:test";
import assert from "node:assert/strict";
import { enlaceDePlaud, parametros } from "../../scripts/plaud-cli-import.mjs";

test("reconoce la URL temporal sin revelar tokens", () => {
  assert.equal(enlaceDePlaud("Audio URL: https://media.example.com/recording.mp3?sig=abc"), "https://media.example.com/recording.mp3?sig=abc");
});
test("descarta salidas sin audio descargable", () => {
  assert.throws(() => enlaceDePlaud("audio unavailable"), /no devolvio/);
});
test("parametros de importacion", () => {
  assert.deepEqual(parametros(["--meeting", "x", "--file", "y", "--seconds", "20", "--transcribe"]), {
    meeting: "x", file: "y", seconds: "20", transcribe: true,
  });
});
test("exige valor para argumentos", () => {
  assert.throws(() => parametros(["--file"]), /Argumentos incorrectos/);
});
