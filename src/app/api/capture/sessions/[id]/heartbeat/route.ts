import { NextResponse } from "next/server";

import { ApiError, checkRateLimit, toErrorResponse } from "@/lib/api/http";
import { cargarSesionDeDocente } from "@/lib/capture/access";
import { MINUTOS_SIN_LATIDO, registrarLatido } from "@/lib/capture/repository";
import { requireApiSession } from "@/lib/session";

export const runtime = "nodejs";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiSession(request);
    const { id } = await context.params;
    const sesion = await cargarSesionDeDocente(session, id);
    if (sesion.actor_id !== session.profile.id) throw new ApiError(403, "Solo quien abrió la captura puede enviar el latido.");
    await checkRateLimit(session, "capture-heartbeat", 20);
    const latida = await registrarLatido(sesion);

    return NextResponse.json(
      {
        session: latida,
        // Se dice cada cuánto hay que volver, para que el cliente no tenga que
        // adivinarlo ni llevar el número duplicado. Un tercio del plazo deja
        // margen para perder dos latidos seguidos sin consecuencias.
        siguienteEnSegundos: Math.floor((MINUTOS_SIN_LATIDO * 60) / 3),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
