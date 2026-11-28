import { NextResponse } from "next/server";
import { z } from "zod";

import { ApiError, readJson, toErrorResponse } from "@/lib/api/http";
import { cargarSesionDeDocente } from "@/lib/capture/access";
import { autorizarDispositivo } from "@/lib/capture/devices";
import { avanzar, cambiarSinEvento } from "@/lib/capture/repository";
import { requireApiSession } from "@/lib/session";

export const runtime = "nodejs";

const cuerpo = z.object({
  /**
   * Los tres primeros dígitos del número de serie, no el número completo. El
   * completo identifica un aparato concreto y no hace falta para decidir si el
   * modelo está soportado, así que no se pide y no se guarda.
   */
  prefijoSerie: z.string().length(3),
});

/**
 * Vincula un dispositivo autorizado a la sesión.
 *
 * **Hoy esto devuelve 409 siempre, y es lo correcto.** Para pasar de aquí hacen
 * falta tres cosas que no están: que PLAUD confirme que el modelo está
 * soportado, las credenciales de socio, y ACTA PRO Connect, que es quien habla
 * por Bluetooth con el aparato —el servidor no lo ve nunca—.
 *
 * El endpoint existe igualmente porque es la pieza que faltará cuando lleguen,
 * y porque es el sitio donde queda escrito que **no se puede dar un dispositivo
 * por conectado sin comprobarlo**. La respuesta dice exactamente qué falta, de
 * modo que la pantalla no tenga que adivinarlo ni inventarse un mensaje.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiSession(request);
    const { id } = await context.params;
    const sesion = await cargarSesionDeDocente(session, id);

    if (sesion.source !== "plaud") {
      throw new ApiError(409, "Esta captura no es de dispositivo externo.");
    }

    const { prefijoSerie } = await readJson(request, cuerpo);
    const resultado = autorizarDispositivo(prefijoSerie);

    if (!resultado.autorizado) {
      // 409 y no 400: la petición es correcta, lo que no se puede es cumplirla.
      return NextResponse.json(
        { error: resultado.detalle, motivo: resultado.motivo },
        { status: 409, headers: { "Cache-Control": "no-store" } },
      );
    }

    // Camino que hoy no se alcanza. Queda escrito para que, el día que se
    // alcance, el evento y el estado ya estén en su sitio.
    //
    // Dos pasos y no uno: la máquina no admite ir de `disconnected` a
    // `connected` de golpe, porque emparejar lleva su tiempo y durante ese rato
    // la pantalla tiene que poder decir «conectando» en lugar de quedarse
    // callada. El primer paso no lleva evento: ninguno de los siete describe
    // «he empezado a buscar el aparato».
    const emparejando = await cambiarSinEvento(sesion, "connecting");
    const vinculada = await avanzar(
      emparejando,
      "device.connected",
      { dispositivo_modelo: resultado.modelo },
      { device_model: resultado.modelo },
    );
    return NextResponse.json({ session: vinculada }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return toErrorResponse(error);
  }
}
