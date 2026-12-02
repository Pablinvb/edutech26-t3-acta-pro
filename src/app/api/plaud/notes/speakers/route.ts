import { NextResponse } from "next/server";
import { z } from "zod";

import { ApiError, checkRateLimit, readJson, toErrorResponse } from "@/lib/api/http";
import { requireApiSession, requireMeetingAccess } from "@/lib/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

/**
 * La correspondencia entre las voces que PLAUD distinguió y los participantes
 * registrados.
 *
 * ## Por qué es manual
 *
 * PLAUD distinguió diez voces en la reunión que motivó esto y hay nueve
 * participantes registrados. Esa diferencia **no es un error que haya que
 * cuadrar**: pudo entrar alguien que no estaba convocado, o el aparato pudo
 * partir la voz de una misma persona en dos. Repartir las diez voces entre los
 * nueve nombres para que «cuadre» produciría un acta que atribuye frases a
 * quien no las dijo.
 *
 * Así que la decide la persona que estuvo en la reunión, una voz a la vez, y
 * **«no identificado» es una respuesta legítima**, no un hueco pendiente.
 *
 * La operación es idempotente por voz: corregir reemplaza en lugar de acumular.
 */

const cuerpo = z.object({
  meetingId: z.uuid(),
  speakerLabel: z.string().trim().min(1).max(60),
  /** Nulo deja la voz como «Hablante no identificado». */
  participantId: z.uuid().nullable(),
});

export async function POST(request: Request) {
  try {
    const session = await requireApiSession(request);
    if (session.mode !== "supabase") {
      throw new ApiError(403, "Se requiere una sesión docente con base de datos real.");
    }
    const datos = await readJson(request, cuerpo);
    await requireMeetingAccess(session, datos.meetingId);
    await checkRateLimit(session, "plaud-speaker-assign", 200);

    // Con la sesión de la persona, no con el rol de servicio: la función de
    // Postgres comprueba `auth.uid()` contra el docente de la reunión, y esa
    // comprobación es la que hace que la correspondencia sea atribuible.
    const db = await createSupabaseServerClient();
    const { error } = await db.rpc("asignar_voz_plaud", {
      p_meeting: datos.meetingId,
      p_speaker: datos.speakerLabel,
      p_participant: datos.participantId,
    });

    if (error) {
      const estado = error.code === "42501" ? 403 : error.code === "23514" ? 409 : 503;
      throw new ApiError(estado, error.message);
    }

    return NextResponse.json(
      { ok: true, identificado: datos.participantId !== null },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
