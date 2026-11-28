import { test } from "node:test";
import assert from "node:assert/strict";
import { enlaceDePlaud, parametros, importar, tipoAudioPlaud } from "../../scripts/plaud-cli-import.mjs";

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

test("la continuación sin permiso o con un proveedor reservado nunca solicita Deepgram", async t => {
  const entorno = { ACTA_PRO_ACCESS_TOKEN: "prueba", ACTA_PRO_URL: "http://localhost",
    NEXT_PUBLIC_SUPABASE_URL: "http://localhost", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "prueba",
    ACTA_PRO_PILOT_CONFIRMED: "yes" };
  for (const [k, valor] of Object.entries(entorno)) {
    const anterior = process.env[k];
    process.env[k] = valor;
    t.after(() => { if (anterior === undefined) delete process.env[k]; else process.env[k] = anterior; });
  }
  const uuid = "00000000-0000-4000-8000-000000000001";
  const args = ["--meeting", uuid, "--file", "f_prueba", "--seconds", "10.044", "--session", uuid];
  const { createHash } = await import("node:crypto");
  const idem = "plaud-cli-" + createHash("sha256").update(uuid + ":f_prueba").digest("hex");
  const peticiones = t.mock.method(globalThis, "fetch", async (_url, opts) => {
    assert.equal(opts.method, "GET");
    return Response.json({ session: { meeting_id: uuid, idempotency_key: idem, audio_sha256: "huella",
      state: "transcribing", provider: "deepgram" } });
  });
  await assert.rejects(importar(args), /requiere/);
  assert.equal(peticiones.mock.callCount(), 0);
  await assert.rejects(importar([...args, "--transcribe"]), /solicitud de proveedor/);
  assert.equal(peticiones.mock.callCount(), 1);
});

test("identifica WAV y M4A aunque PLAUD envíe un MIME genérico", () => {
  assert.equal(tipoAudioPlaud(Buffer.from("RIFF0000WAVE"), "application/octet-stream"), "audio/wav");
  assert.equal(tipoAudioPlaud(Buffer.from("0000ftypM4A "), "application/octet-stream"), "audio/mp4");
  assert.throws(() => tipoAudioPlaud(Buffer.from("desconocido"), "application/octet-stream"), /formato/);
});
