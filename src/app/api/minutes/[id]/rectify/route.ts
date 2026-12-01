import { NextResponse } from "next/server";
import { z } from "zod";

import { ApiError, checkRateLimit, readJson, toErrorResponse } from "@/lib/api/http";
import { RepositoryRuleError } from "@/lib/data/supabase-repository";
import { requireApiSession, requireMeetingAccess } from "@/lib/session";

export const runtime = "nodejs";

/**
 * Abrir y desistir de la rectificación de un acta firmada.
 *
 * ## Por qué esto no es «reabrir el acta»
 *
 * Reabrir deshace: devuelve el acta a borrador y revoca sus firmas. Por eso
 * `/api/minutes/[id]/reopen` se niega en cuanto hay una firma o un PDF
 * definitivo, y debe seguir negándose.
 *
 * Rectificar **no deshace nada**. El acta firmada se queda exactamente como
 * está —sellada, con sus firmas y su huella— y al lado nace una versión nueva
 * que dice qué se corrige y por qué. Las dos conviven en el expediente, que es
 * como un órgano colegiado corrige un acta en papel.
 *
 * Toda la validación está en `create_minutes_rectification`, que además es
 * idempotente: un doble clic no abre dos versiones.
 */

const persona = z.object({
  display_name: z.string().trim().min(2).max(160),
  position_title: z.string().trim().min(2).max(100).optional(),
  department: z.string().trim().max(120).optional(),
  required_signer: z.boolean().default(false),
});

const cuerpo = z.object({
  // El motivo es obligatorio y no puede ser una palabra: es lo que queda en el
  // expediente explicando por qué existe una segunda versión.
  reason: z.string().trim().min(10).max(2000),
  additional: z.array(persona).max(28).default([]),
});

/** Traduce el código de Postgres al estado HTTP que le corresponde. */
function comoApiError(error: unknown): never {
  if (error instanceof RepositoryRuleError) {
    const estado = error.code === "42501" ? 403 : error.code === "22023" ? 422 : 409;
    throw new ApiError(estado, error.message);
  }
  throw error;
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiSession(request);
    const { id } = await context.params;
    const minutes = await session.repository.getMinutes(id);
    if (!minutes) throw new ApiError(404, "El acta no existe.");
    await requireMeetingAccess(session, minutes.meeting_id);
    await checkRateLimit(session, "minutes-rectify", 20);

    const datos = await readJson(request, cuerpo);

    let nueva: string;
    try {
      nueva = await session.repository.createRectification(id, datos.reason, datos.additional);
    } catch (error) {
      comoApiError(error);
    }

    return NextResponse.json(
      { minutes_id: nueva },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}

/** Desiste de una rectificación que todavía no se firmó. */
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiSession(request);
    const { id } = await context.params;
    const minutes = await session.repository.getMinutes(id);
    if (!minutes) throw new ApiError(404, "El acta no existe.");
    await requireMeetingAccess(session, minutes.meeting_id);

    try {
      await session.repository.cancelRectification(id);
    } catch (error) {
      comoApiError(error);
    }

    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return toErrorResponse(error);
  }
}
