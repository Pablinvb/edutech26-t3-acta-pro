import { NextResponse } from "next/server";
import { z } from "zod";

import { readJson, toErrorResponse } from "@/lib/api/http";
import { cargarSesionDeDocente } from "@/lib/capture/access";
import { confirmarTransferencia, prepararDestino } from "@/lib/capture/audio";
import { requireApiSession } from "@/lib/session";

export const runtime = "nodejs";

/**
 * Recepción del audio de una captura.
 *
 * Dos pasos: pedir destino, y confirmar qué se subió. El audio **no pasa por
 * aquí**: va directo al almacenamiento privado con un permiso de un solo uso.
 *
 * La lógica vive en `src/lib/capture/audio.ts`, no en este archivo. La
 * comprobación contra el almacenamiento es la parte que de verdad puede fallar,
 * y dentro de un manejador de Next no se puede probar sin montar media
 * aplicación.
 */

const confirmacion = z.object({
  bytes: z.number().int().positive(),
  /**
   * Huella del archivo que subió el cliente. No es decorativa: es lo único que
   * distingue «se transfirió» de «se dijo que se transfirió».
   */
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiSession(request);
    const { id } = await context.params;
    const sesion = await cargarSesionDeDocente(session, id);

    return NextResponse.json(await prepararDestino(sesion), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiSession(request);
    const { id } = await context.params;
    const sesion = await cargarSesionDeDocente(session, id);
    const datos = await readJson(request, confirmacion);

    const transferida = await confirmarTransferencia(sesion, datos.bytes, datos.sha256);
    return NextResponse.json({ session: transferida }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return toErrorResponse(error);
  }
}
