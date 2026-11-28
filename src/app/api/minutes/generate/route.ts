import { NextResponse } from "next/server";
import { z } from "zod";

import { requireApiSession, requireMeetingAccess } from "@/lib/session";
import { ApiError, checkRateLimit, readJson, toErrorResponse } from "@/lib/api/http";
import { getEnv, isAnthropicConfigured } from "@/lib/env";
import { generadorRegistrado, generarBorrador, proveedorConfigurado } from "@/lib/anthropic/provider";
import { enqueue, generationFingerprint } from "@/lib/anthropic/jobs";
import { generateDemoMinutes } from "@/lib/demo/demo-minutes";
import { assertTransition } from "@/lib/meeting-state";
import { asegurarEtapaHablantes } from "@/lib/capture/complete";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Minutes } from "@/lib/schemas/minutes";

export const runtime = "nodejs";
export const maxDuration = 120;

const bodySchema = z.object({ meetingId: z.string().min(1) });

/**
 * Genera una nueva versión del borrador del acta.
 * El resultado siempre nace como BORRADOR: la aprobación es humana.
 */
export async function POST(request: Request) {
  try {
    const session = await requireApiSession();
    const { meetingId } = await readJson(request, bodySchema);
    let meeting = await requireMeetingAccess(session, meetingId);

    await checkRateLimit(session, "minutes", 8);

    // Compruebe primero los segmentos reales; el estado de la reunión puede
    // haberse quedado en ready/recording tras finalizar una captura PLAUD.
    const segments = await session.repository.listSegments(meetingId);
    if (segments.length === 0) {
      throw new ApiError(409, "No hay intervenciones transcritas guardadas. Finalice la transcripción antes de generar el acta.");
    }

    if (meeting.status === "ready" || meeting.status === "recording") {
      // La reconciliación exige una captura realmente COMPLETADA de esta
      // reunión e institución. Nunca avanzamos por el mero hecho de tener
      // segmentos o de que alguien abra esta ruta.
      if (session.mode !== "supabase") {
        throw new ApiError(409, "Esta reunión todavía no ha terminado la grabación.");
      }
      const { data: capture, error: captureError } = await createSupabaseAdminClient()
        .from("capture_sessions")
        .select("id")
        .eq("meeting_id", meetingId)
        .eq("institution_id", session.institution.id)
        .eq("state", "completed")
        .limit(1)
        .maybeSingle();
      if (captureError) throw new ApiError(503, "No se pudo comprobar el estado de la captura.");
      if (!capture) {
        throw new ApiError(409, "La transcripción existe, pero la captura aún no está completada. Revise el estado de Grabación.");
      }
      await asegurarEtapaHablantes(session, meetingId);
      meeting = await requireMeetingAccess(session, meetingId);
    }
    if (!["processing", "draft"].includes(meeting.status)) {
      throw new ApiError(409, "La reunión no está lista para generar el borrador. Estado actual: " + meeting.status);
    }

    const detail = await session.repository.getMeetingDetail(meetingId);
    if (!detail) throw new ApiError(404, "La reunión no está disponible.");

    const speakerNames = Object.fromEntries(
      detail.participants
        .filter((participant) => participant.speaker_label)
        .map((participant) => [participant.speaker_label!, participant.display_name]),
    );

    // La cola se usa cuando hay base real y hay con qué generar. El proveedor
    // simulado tambien va por la cola: asi el recorrido de pruebas ejercita el
    // mismo camino que produccion, incluida la funcion de fondo.
    const simulado = proveedorConfigurado() === "simulado";
    if (session.mode === "supabase" && (simulado || isAnthropicConfigured())) {
      const job = await enqueue(meetingId, session.institution.id, session.profile.id,
        generationFingerprint(detail, segments, speakerNames));
      return NextResponse.json(job, { status: 202 });
    }
    const env = getEnv();
    let content: Minutes;
    let generator: "anthropic" | "demo";
    let model: string | null;

    if (simulado || isAnthropicConfigured(env)) {
      const result = await generarBorrador(detail, segments, speakerNames);
      content = result.minutes;
      generator = generadorRegistrado(result.proveedor);
      model = result.model;
    } else {
      if (!env.DEMO_MODE) {
        throw new ApiError(503, "Anthropic no está configurado y el modo demostración está desactivado.");
      }
      content = generateDemoMinutes(segments, speakerNames);
      generator = "demo";
      model = null;
    }

    const record = await session.repository.createMinutes({
      meeting_id: meetingId,
      content,
      generator,
      model,
    });

    if (meeting.status === "processing") {
      assertTransition(meeting.status, "draft");
      await session.repository.updateMeeting(meetingId, { status: "draft" });
    }

    await session.repository.appendAudit({
      institution_id: session.institution.id,
      actor_id: session.profile.id,
      meeting_id: meetingId,
      action: "minutes.generated",
      // Métricas, no contenido.
      metadata_json: {
        version: record.version,
        generator,
        model,
        segments: segments.length,
        agreements: content.agreements.length,
        language_flags: content.language_flags.length,
      },
    });

    return NextResponse.json({ minutesId: record.id, version: record.version, generator });
  } catch (error) {
    return toErrorResponse(error);
  }
}
