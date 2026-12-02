import { NextResponse } from "next/server";
import { z } from "zod";

import { ApiError, checkRateLimit, toErrorResponse } from "@/lib/api/http";
import { intervencionesGuardadas } from "@/lib/plaud/notes-repository";
import { requireApiSession, requireMeetingAccess } from "@/lib/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

/**
 * Las intervenciones de PLAUD, paginadas y filtrables.
 *
 * Existe como ruta aparte porque son 1396 y la pantalla no puede traerlas
 * todas: se buscan, se filtran por voz y se recorren por páginas.
 *
 * Se lee con la **sesión de la persona**, no con el rol de servicio. La función
 * de Postgres comprueba que sea el docente responsable de la reunión y audita
 * la consulta, y saltarse eso con la clave de servicio dejaría los accesos a la
 * conversación sobre salud de menores sin rastro.
 */

const consulta = z.object({
  meetingId: z.uuid(),
  buscar: z.string().trim().max(200).optional(),
  interlocutor: z.string().trim().max(60).optional(),
  limite: z.coerce.number().int().min(1).max(200).default(50),
  desplazamiento: z.coerce.number().int().min(0).max(100_000).default(0),
});

export async function GET(request: Request) {
  try {
    const session = await requireApiSession(request);
    if (session.mode !== "supabase") {
      throw new ApiError(403, "Se requiere una sesión docente con base de datos real.");
    }

    const url = new URL(request.url);
    const analizada = consulta.safeParse({
      meetingId: url.searchParams.get("meetingId") ?? undefined,
      buscar: url.searchParams.get("buscar") ?? undefined,
      interlocutor: url.searchParams.get("interlocutor") ?? undefined,
      limite: url.searchParams.get("limite") ?? undefined,
      desplazamiento: url.searchParams.get("desplazamiento") ?? undefined,
    });
    if (!analizada.success) throw new ApiError(422, "Consulta no válida.");
    const datos = analizada.data;

    await requireMeetingAccess(session, datos.meetingId);
    await checkRateLimit(session, "plaud-segments-read", 300);

    const db = await createSupabaseServerClient();
    const intervenciones = await intervencionesGuardadas(db, datos.meetingId, {
      buscar: datos.buscar,
      interlocutor: datos.interlocutor,
      limite: datos.limite,
      desplazamiento: datos.desplazamiento,
    });

    return NextResponse.json(
      {
        intervenciones,
        total: intervenciones[0]?.total ?? 0,
        desplazamiento: datos.desplazamiento,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
