import { NextResponse } from "next/server";
import { z } from "zod";

import { ApiError, checkRateLimit, readJson, toErrorResponse } from "@/lib/api/http";
import { RepositoryRuleError } from "@/lib/data/supabase-repository";
import { requireApiSession, requireMeetingAccess } from "@/lib/session";

export const runtime = "nodejs";

/**
 * El listado de firmantes de **una versión** del acta.
 *
 * No se confunde con el listado de la reunión: aquel registra quién estuvo, y
 * eso es un hecho que no se reescribe —`lock_institutional_roster` lo
 * garantiza—. Este registra quién suscribe esta versión del documento, que en
 * una rectificación puede incluir a personas que no asistieron.
 *
 * La distinción llega hasta el PDF: cada firma se rotula «presente en la
 * sesión» o «suscribe la rectificación», de modo que el documento no da a
 * entender que todos estuvieron allí.
 */

const persona = z.object({
  display_name: z.string().trim().min(2).max(160),
  position_title: z.string().trim().min(2).max(100).optional(),
  department: z.string().trim().max(120).optional(),
  required_signer: z.boolean().default(false),
});

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiSession(request);
    const { id } = await context.params;
    const minutes = await session.repository.getMinutes(id);
    if (!minutes) throw new ApiError(404, "El acta no existe.");
    await requireMeetingAccess(session, minutes.meeting_id);

    const roster = await session.repository.listMinutesRoster(id);
    return NextResponse.json({ roster }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiSession(request);
    const { id } = await context.params;
    const minutes = await session.repository.getMinutes(id);
    if (!minutes) throw new ApiError(404, "El acta no existe.");
    await requireMeetingAccess(session, minutes.meeting_id);
    await checkRateLimit(session, "minutes-roster-add", 60);

    const datos = await readJson(request, persona);

    try {
      // Idempotente por nombre: repetir la llamada devuelve la fila existente
      // en lugar de duplicar a la persona.
      const rosterId = await session.repository.addRectificationParticipant(id, datos);
      return NextResponse.json({ roster_id: rosterId }, { status: 201, headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      if (error instanceof RepositoryRuleError) {
        const estado = error.code === "42501" ? 403 : error.code === "22023" ? 422 : 409;
        throw new ApiError(estado, error.message);
      }
      throw error;
    }
  } catch (error) {
    return toErrorResponse(error);
  }
}
