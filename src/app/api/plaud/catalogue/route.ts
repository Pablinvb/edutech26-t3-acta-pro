import { NextResponse } from "next/server";
import { z } from "zod";

import { ApiError, checkRateLimit, readJson, toErrorResponse } from "@/lib/api/http";
import { requireApiSession, requireMeetingAccess } from "@/lib/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

/**
 * El catálogo de grabaciones de PLAUD de cada docente.
 *
 * ## Por qué esta ruta existe, en una frase
 *
 * Porque PLAUD **no deja** que un servidor remoto lea la cuenta personal de
 * nadie. Comprobado en su documentación oficial: no hay flujo de autorización
 * para terceros. Lo único que puede hablar con la cuenta es el CLI oficial,
 * autenticado en el equipo de la persona.
 *
 * Así que el agente local lee el catálogo y **lo publica aquí**, con conexiones
 * salientes y autenticándose como el propio docente. Desde ese momento el
 * docente ve su lista desde cualquier equipo, con el agente encendido o no.
 *
 * ## Quién puede hacer qué
 *
 * - `GET` lo usa la interfaz: devuelve **solo** las grabaciones del docente que
 *   pregunta, de la más reciente a la más antigua.
 * - `PUT` lo usa el agente: reemplaza el catálogo de ese docente. Es
 *   idempotente, de modo que el agente puede reenviarlo entero sin duplicar.
 * - `POST` lo usa la interfaz: pide importar una grabación a una reunión. No
 *   importa nada por sí mismo; deja la petición anotada para que el agente la
 *   recoja, porque el audio solo lo puede traer él.
 *
 * En los tres casos el dueño es `auth.uid()`: el catálogo de PLAUD es personal
 * y dos docentes del mismo centro no comparten cuenta.
 */

const ID_ARCHIVO = /^f_[a-f0-9]{32}$/;

const grabacion = z.object({
  fileId: z.string().regex(ID_ARCHIVO),
  title: z.string().trim().min(1).max(300),
  // PLAUD entrega la fecha sin hora en su listado; se acepta cualquiera de las
  // dos formas y se guarda como instante.
  recordedAt: z.string().datetime().nullable().optional(),
  seconds: z.number().positive().max(43200).nullable().optional(),
});

const sincronizacion = z.object({
  // Hasta doscientas por envío. El agente pagina si tiene más.
  recordings: z.array(grabacion).max(200),
});

const peticionDeImportacion = z.object({
  fileId: z.string().regex(ID_ARCHIVO),
  meetingId: z.uuid(),
});

/** Lo que la interfaz necesita para pintar la lista, y nada más. */
const CAMPOS =
  "id,file_id,title,recorded_at,seconds,requested_meeting_id,requested_at," +
  "capture_session_id,imported_at,failure_reason,synced_at";

export async function GET(request: Request) {
  try {
    const session = await requireApiSession(request);
    if (session.mode !== "supabase") {
      throw new ApiError(403, "Se requiere una sesión docente con base de datos real.");
    }

    const soloPendientes = new URL(request.url).searchParams.get("pendientes") === "1";
    const db = createSupabaseAdminClient();

    let consulta = db
      .from("plaud_catalogue")
      .select(CAMPOS)
      // El filtro por docente es el control, no un detalle: la cuenta de PLAUD
      // es personal. Esto corre con el rol de servicio, que no tiene RLS
      // encima, de modo que olvidarlo expondría el catálogo de otra persona.
      .eq("teacher_id", session.profile.id)
      .eq("institution_id", session.institution.id);

    if (soloPendientes) {
      // Lo que el agente viene a buscar: lo pedido y aún sin importar.
      consulta = consulta.not("requested_meeting_id", "is", null).is("capture_session_id", null);
    }

    const { data, error } = await consulta
      .order("recorded_at", { ascending: false, nullsFirst: false })
      .limit(200);
    if (error) throw new ApiError(503, "No se pudo consultar el catálogo de grabaciones.");

    return NextResponse.json(
      { recordings: data ?? [] },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}

/** El agente publica el catálogo que leyó del CLI oficial. */
export async function PUT(request: Request) {
  try {
    const session = await requireApiSession(request);
    if (session.mode !== "supabase") {
      throw new ApiError(403, "Se requiere una sesión docente con base de datos real.");
    }
    await checkRateLimit(session, "plaud-catalogue-sync", 30);

    const { recordings } = await readJson(request, sincronizacion);
    const db = createSupabaseAdminClient();
    const ahora = new Date().toISOString();

    if (recordings.length > 0) {
      const { error } = await db.from("plaud_catalogue").upsert(
        recordings.map((r) => ({
          institution_id: session.institution.id,
          teacher_id: session.profile.id,
          file_id: r.fileId,
          title: r.title,
          recorded_at: r.recordedAt ?? null,
          seconds: r.seconds ?? null,
          synced_at: ahora,
        })),
        // La clave es (docente, archivo): reenviar el catálogo completo
        // actualiza lo que haya cambiado y no duplica nada.
        //
        // Nótese que **no se tocan** `requested_meeting_id` ni
        // `capture_session_id`: una sincronización no debe borrar una petición
        // que el docente acaba de hacer ni olvidar una importación ya hecha.
        { onConflict: "teacher_id,file_id", ignoreDuplicates: false },
      );
      if (error) throw new ApiError(503, "No se pudo guardar el catálogo.");
    }

    await session.repository.appendAudit({
      institution_id: session.institution.id,
      actor_id: session.profile.id,
      meeting_id: null,
      action: "plaud.catalogue.synced",
      // Recuentos, nunca títulos: el nombre de una grabación puede llevar el
      // nombre de un estudiante.
      metadata_json: { grabaciones: recordings.length },
    });

    return NextResponse.json(
      { guardadas: recordings.length, sincronizado: ahora },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}

/** La interfaz pide importar una grabación a una reunión. */
export async function POST(request: Request) {
  try {
    const session = await requireApiSession(request);
    if (session.mode !== "supabase") {
      throw new ApiError(403, "Se requiere una sesión docente con base de datos real.");
    }
    const { fileId, meetingId } = await readJson(request, peticionDeImportacion);

    // La reunión tiene que ser suya, y con el consentimiento registrado: la
    // misma condición que para grabar con micrófono. Importar audio de una
    // reunión es grabarla, solo que a posteriori.
    const meeting = await requireMeetingAccess(session, meetingId);
    if (meeting.teacher_id !== session.profile.id) throw new ApiError(403,"Solo el responsable puede asociar una grabación.");
    const participantes = await session.repository.listParticipants(meetingId);
    if (!participantes.length || participantes.some((p) => p.consent_status !== "granted")) {
      throw new ApiError(
        403,
        "Registre el consentimiento de todas las personas participantes antes de importar el audio.",
      );
    }
    await checkRateLimit(session, "plaud-import-request", 20);

    const db = createSupabaseAdminClient();
    const { data, error } = await db
      .from("plaud_catalogue")
      .update({ requested_meeting_id: meetingId, requested_at: new Date().toISOString(), failure_reason: null })
      .eq("teacher_id", session.profile.id)
      .eq("institution_id", session.institution.id)
      .eq("file_id", fileId)
      // No se vuelve a pedir una ya importada: eso es lo que evita pagar dos
      // transcripciones del mismo audio por un segundo clic.
      .is("capture_session_id", null)
      .is("requested_meeting_id",null)
      .select(CAMPOS)
      .maybeSingle();

    if (error) throw new ApiError(503, "No se pudo registrar la petición de importación.");
    if (!data) {
      throw new ApiError(
        409,
        "Esa grabación no está en su catálogo o ya se importó. Actualice la lista para verla.",
      );
    }

    await session.repository.appendAudit({
      institution_id: session.institution.id,
      actor_id: session.profile.id,
      meeting_id: meetingId,
      action: "plaud.import.requested",
      metadata_json: { file_id: fileId },
    });

    return NextResponse.json({ recording: data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return toErrorResponse(error);
  }
}
