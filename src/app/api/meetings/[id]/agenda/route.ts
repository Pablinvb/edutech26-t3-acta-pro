import { NextResponse } from "next/server";
import { z } from "zod";

import { ApiError, checkRateLimit, readJson, toErrorResponse } from "@/lib/api/http";
import { requireApiSession, requireMeetingAccess } from "@/lib/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

/**
 * Traslada la agenda sensible al expediente restringido, y la consulta.
 *
 * ## El problema concreto
 *
 * La agenda de una reunión directiva puede contener —y en la que motivó esto
 * contiene— el nombre de un estudiante junto a su diagnóstico médico. Esa
 * agenda **se imprime en el PDF** que circula por toda la institución, y
 * cualquier perfil del centro la puede leer en la ficha de la reunión.
 *
 * Ocultarla en la pantalla no habría servido de nada mientras siguiera en un
 * campo legible. Así que el original **se traslada**: pasa a una tabla del
 * esquema privado, que PostgREST no expone, y en su lugar queda la descripción
 * general que es la que circula.
 *
 * ## Lo que no se hace
 *
 * No se borra nada. El texto original queda guardado literal, con su huella, y
 * el traslado se audita. Quien tenga autorización lo consulta por el `GET` de
 * esta misma ruta, y **esa consulta también queda registrada**: un acceso a
 * datos de salud que no deja rastro no es un acceso controlado.
 */

const cuerpo = z.object({
  /**
   * La descripción que circulará en su lugar.
   *
   * Obligatoria y con un mínimo: una agenda sustituida por «varios temas» deja
   * el acta sin orden del día, que es información institucional legítima.
   */
  agendaPublica: z.string().trim().min(10).max(2400),
});

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiSession(request);
    if (session.mode !== "supabase") {
      throw new ApiError(403, "Se requiere una sesión docente con base de datos real.");
    }
    const { id } = await context.params;
    await requireMeetingAccess(session, id);
    await checkRateLimit(session, "meeting-agenda-restrict", 20);

    const datos = await readJson(request, cuerpo);

    // Con la sesión de la persona: la función comprueba `auth.uid()` contra el
    // docente de la reunión, y es esa comprobación la que hace el traslado
    // atribuible a alguien.
    const db = await createSupabaseServerClient();
    const { error } = await db.rpc("restringir_agenda", {
      p_meeting: id,
      p_agenda_publica: datos.agendaPublica,
    });

    if (error) {
      const estado = error.code === "42501" ? 403 : error.code === "22023" ? 422 : 409;
      throw new ApiError(estado, error.message);
    }

    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return toErrorResponse(error);
  }
}

/** Consulta la agenda original restringida. Queda auditada. */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiSession(request);
    if (session.mode !== "supabase") {
      throw new ApiError(403, "Se requiere una sesión docente con base de datos real.");
    }
    const { id } = await context.params;
    await requireMeetingAccess(session, id);
    await checkRateLimit(session, "meeting-agenda-read", 60);

    const db = await createSupabaseServerClient();
    const { data, error } = await db.rpc("leer_agenda_restringida", { p_meeting: id });

    if (error) {
      const estado = error.code === "42501" ? 403 : 404;
      throw new ApiError(estado, error.message);
    }

    return NextResponse.json(
      { agenda: data as string },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
