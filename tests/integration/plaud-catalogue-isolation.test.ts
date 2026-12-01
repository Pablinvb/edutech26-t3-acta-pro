import { randomUUID } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { adminClient, anonClient, fixtureIds, signedInClient } from "./local-stack";

/**
 * Aislamiento del catálogo personal de PLAUD.
 *
 * ## Qué se está protegiendo aquí
 *
 * La cuenta de PLAUD es **personal**. Dos docentes del mismo colegio no
 * comparten grabaciones, y una grabación lleva dentro la voz de familias y de
 * menores, así que una fuga entre docentes no es un detalle de permisos: es un
 * incidente de protección de datos.
 *
 * La ruta `/api/plaud/catalogue` filtra por `teacher_id`, pero esa ruta corre
 * con el rol de servicio, que **no tiene RLS encima**. Si el filtro se cayera
 * de una consulta, nada en la base lo impediría. Por eso se prueban las dos
 * capas por separado:
 *
 * 1. Que la política de RLS no deje ver el catálogo ajeno a un docente
 *    autenticado, aunque pida explícitamente las filas de otro.
 * 2. Que el rol `authenticated` **no pueda escribir** en la tabla: publicar el
 *    catálogo es cosa del servidor, no del navegador.
 */
describe("aislamiento del catálogo de PLAUD por docente", () => {
  const propios = fixtureIds();
  const ajenos = fixtureIds();
  let admin: SupabaseClient;
  let clienteA: SupabaseClient;
  let docenteA: string;
  let docenteB: string;
  const filaA = randomUUID();
  const filaB = randomUUID();
  const archivoA = "f_" + randomUUID().replace(/-/g, "") + "";
  const archivoB = "f_" + randomUUID().replace(/-/g, "") + "";

  beforeAll(async () => {
    admin = adminClient();

    const a = await signedInClient(propios.email);
    docenteA = a.userId;
    clienteA = a.client;
    const b = await signedInClient(ajenos.email);
    docenteB = b.userId;

    // Los dos docentes en la **misma** institución: así se comprueba que el
    // aislamiento es por persona y no solo por centro, que es el error fácil.
    const fallo = async (etiqueta: string, p: PromiseLike<{ error: unknown }>) => {
      const { error } = await p;
      if (error) throw new Error(`${etiqueta}: ${(error as { message?: string }).message}`);
    };

    await fallo(
      "institución",
      admin.from("institutions").insert({ id: propios.institution, name: "Centro compartido" }),
    );
    for (const [id, correo] of [
      [docenteA, propios.email],
      [docenteB, ajenos.email],
    ] as const) {
      await fallo(
        "perfil",
        admin.from("profiles").insert({
          id,
          full_name: "Docente " + id.slice(0, 4),
          email: correo,
          role: "teacher",
          institution_id: propios.institution,
        }),
      );
    }

    await fallo(
      "catálogo",
      admin.from("plaud_catalogue").insert([
        {
          id: filaA,
          institution_id: propios.institution,
          teacher_id: docenteA,
          file_id: archivoA,
          title: "Grabación de la docente A",
          seconds: 120,
        },
        {
          id: filaB,
          institution_id: propios.institution,
          teacher_id: docenteB,
          file_id: archivoB,
          title: "Grabación del docente B",
          seconds: 240,
        },
      ]),
    );
  });

  afterAll(async () => {
    await admin.from("plaud_catalogue").delete().in("id", [filaA, filaB]);
    await admin.from("profiles").delete().in("id", [docenteA, docenteB]);
    await admin.from("institutions").delete().eq("id", propios.institution);
    await admin.auth.admin.deleteUser(docenteA).catch(() => undefined);
    await admin.auth.admin.deleteUser(docenteB).catch(() => undefined);
  });

  it("la docente ve su propia grabación", async () => {
    const { data, error } = await clienteA.from("plaud_catalogue").select("id,file_id,title");
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
    expect(data![0].id).toBe(filaA);
    expect(data![0].file_id).toBe(archivoA);
  });

  it("no ve la del otro docente ni pidiéndola por su identificador", async () => {
    const porId = await clienteA.from("plaud_catalogue").select("id").eq("id", filaB);
    expect(porId.error).toBeNull();
    expect(porId.data).toEqual([]);

    // Y tampoco filtrando por el `teacher_id` ajeno, que es el intento obvio.
    const porDocente = await clienteA.from("plaud_catalogue").select("id").eq("teacher_id", docenteB);
    expect(porDocente.error).toBeNull();
    expect(porDocente.data).toEqual([]);

    // Ni por el identificador de archivo, que es lo que el agente usa.
    const porArchivo = await clienteA.from("plaud_catalogue").select("id").eq("file_id", archivoB);
    expect(porArchivo.error).toBeNull();
    expect(porArchivo.data).toEqual([]);
  });

  it("un visitante sin sesión no ve nada en absoluto", async () => {
    const { data, error } = await anonClient().from("plaud_catalogue").select("id");
    // Da igual si responde lista vacía o deniega el permiso: lo que no puede
    // ocurrir es que devuelva una fila.
    expect(data ?? []).toEqual([]);
    if (error) expect(error.code).toMatch(/42501|PGRST/);
  });

  it("la docente no puede insertar en el catálogo: publicarlo es del servidor", async () => {
    const { error } = await clienteA.from("plaud_catalogue").insert({
      institution_id: propios.institution,
      teacher_id: docenteA,
      file_id: "f_" + randomUUID().replace(/-/g, ""),
      title: "Fila metida desde el navegador",
    });
    expect(error).not.toBeNull();
    expect(error!.code).toBe("42501");
  });

  it("tampoco puede reasignarse una grabación ajena", async () => {
    const { data, error } = await clienteA
      .from("plaud_catalogue")
      .update({ teacher_id: docenteA })
      .eq("id", filaB)
      .select("id");
    // O lo deniega el permiso de escritura, o RLS no le deja ver la fila: en
    // ninguno de los dos casos la grabación cambia de dueño.
    if (!error) expect(data ?? []).toEqual([]);
    else expect(error.code).toBe("42501");

    const comprobacion = await admin.from("plaud_catalogue").select("teacher_id").eq("id", filaB).single();
    expect(comprobacion.data!.teacher_id).toBe(docenteB);
  });

  it("no puede borrar una grabación, ni la suya: el historial de importaciones se conserva", async () => {
    const { error } = await clienteA.from("plaud_catalogue").delete().eq("id", filaA);
    expect(error).not.toBeNull();
    expect(error!.code).toBe("42501");

    const sigue = await admin.from("plaud_catalogue").select("id").eq("id", filaA).single();
    expect(sigue.data!.id).toBe(filaA);
  });

  it("dos docentes pueden tener la misma grabación sin colisionar", async () => {
    // La unicidad es por docente y archivo, no por archivo: si dos personas
    // graban la misma reunión con sus propios dispositivos, ambas filas valen.
    const compartido = "f_" + randomUUID().replace(/-/g, "");
    const primera = await admin.from("plaud_catalogue").insert({
      institution_id: propios.institution,
      teacher_id: docenteA,
      file_id: compartido,
      title: "Misma reunión, dispositivo de A",
    });
    const segunda = await admin.from("plaud_catalogue").insert({
      institution_id: propios.institution,
      teacher_id: docenteB,
      file_id: compartido,
      title: "Misma reunión, dispositivo de B",
    });
    expect(primera.error).toBeNull();
    expect(segunda.error).toBeNull();

    await admin.from("plaud_catalogue").delete().eq("file_id", compartido);
  });
});
