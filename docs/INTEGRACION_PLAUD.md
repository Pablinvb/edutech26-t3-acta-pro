# Integración con PLAUD: capacidades, arquitectura y bloqueos

> **Fase de conectividad.** Nada de lo que hay aquí modifica producción, ni el
> sistema de firmas, ni aplica migraciones. Deepgram sigue siendo la fuente por
> defecto y no se ha tocado.

Documentación consultada el **2026-11-27**: `dev.plaud.ai`,
`dev.plaud.ai/device-sdk`, `dev.plaud.ai/transcription-api/`, `docs.plaud.ai` y
el repositorio público de la plantilla.

Donde la documentación no dice algo, aquí pone **que no lo dice**. No hay ni un
endpoint, ni una credencial, ni una capacidad de streaming inventada.

---

## 1. El hallazgo que decide la arquitectura

**El SDK de PLAUD es solo para iOS y Android.** No existe SDK de navegador ni
de Node.js. La página del Device SDK lo dice sin ambigüedad: *«Drop in iOS and
Android SDKs»*. Los binarios son `PlaudBleSDK.framework` (iOS) y
`plaud-sdk.aar` (Android), y ambos exigen **dispositivo físico**: ni simulador
ni emulador.

De ahí se sigue una consecuencia que conviene asumir antes de diseñar nada:

> **Next.js no puede hablar con el dispositivo.** La conexión es Bluetooth BLE
> —o Wi-Fi para transferencias masivas— desde una aplicación nativa. ACTA PRO
> es una aplicación web: no tiene forma de emparejarse con el PLAUD.

Hace falta **una aplicación intermediaria nativa**. No es una preferencia de
diseño, es la única vía que el SDK ofrece.

## 2. El dispositivo: serie `880`, y no está en la tabla

**Comprobado el 2026-11-28: el número de serie empieza por `880`.**

La documentación del SDK identifica los modelos soportados por el prefijo de
serie, y solo enumera dos:

| Prefijo | Modelo documentado | ¿El suyo? |
| --- | --- | --- |
| `881` | Plaud **NotePro** | No |
| `882` | Plaud **NotePin S** | No |
| `880` | **No aparece en la documentación** | **Sí** |

Esto no significa que el dispositivo sea incompatible. Significa que **la
documentación pública no lo cubre**, y que no hay forma de afirmar que el SDK
lo reconozca sin preguntarlo o sin probarlo con credenciales.

Es, con diferencia, el bloqueo más importante de los que hay: si el `880` no
está soportado por PLAUD Embedded, ninguna de las piezas construidas sirve para
*ese* aparato —seguirían sirviendo para un `881` o `882`—.

**Es la primera pregunta para PLAUD Developer**, antes incluso que el precio.

## 3. ¿Entrega audio durante la grabación? No se puede afirmar

Esta es la pregunta que más importa para ACTA PRO, y la respuesta honesta es
**que la documentación no la resuelve**.

Lo que sí consta:

- **La transcripción es por lotes.** Se sube el audio completo y se consulta el
  resultado cada cinco segundos, hasta veinte minutos. No hay webhooks: el
  mecanismo documentado es la consulta periódica.
- **Hay indicios de audio en vivo por BLE**, pero solo en el README de la
  plantilla, no en la documentación de la API: menciona *«Real-time recording
  with live PCM waveform»* y un flujo `blePcmData` de PCM decodificado a 16 kHz
  mono. **No dice cuándo se emite ese flujo ni qué lo dispara.**

Es decir: puede que la aplicación nativa reciba PCM mientras se graba, pero
**PLAUD no documenta transcripción en vivo**. Si quisiéramos texto en vivo con
un PLAUD, el camino sería que la app nativa capture ese PCM y lo envíe a
Deepgram —no a PLAUD—, y eso es una hipótesis que habría que probar, no algo
que la documentación respalde.

Por eso el registro de fuentes marca PLAUD como **`enVivo: false`**. Cambiarlo
a `true` sin una prueba sería prometer en la interfaz algo que el dispositivo
quizá no hace.

## 4. Dónde se ejecuta cada componente

```
┌──────────────────┐   BLE / Wi-Fi    ┌─────────────────────────┐
│  PLAUD NotePin   │ ───────────────► │  App nativa iOS/Android │
│   (dispositivo)  │                  │   con el SDK de PLAUD   │
└──────────────────┘                  └───────────┬─────────────┘
                                                  │ sube el audio a S3
                                                  │ (URLs prefirmadas)
                                                  ▼
                                      ┌─────────────────────────┐
                                      │   Nube de PLAUD         │
                                      │   Transcription API     │
                                      └───────────┬─────────────┘
                                                  │ consulta periódica
                                                  ▼
┌──────────────────────────────────────────────────────────────┐
│  ACTA PRO · función en segundo plano de Netlify              │
│  consulta la transcripción, la traduce y la guarda en        │
│  transcript_segments                                          │
└──────────────────────────────────────────────────────────────┘
```

Dos decisiones que se siguen de ahí:

- **La consulta periódica no cabe en una ruta de Next.** Veinte minutos de
  espera frente a los 30 segundos que dura una función sincrónica en este plan.
  Su sitio es la función en segundo plano, igual que la generación del acta.
- **La aplicación nativa no la tenemos.** PLAUD ofrece una plantilla
  (`plaud-template-app`, Swift y Kotlin, Apache 2.0) que habría que adaptar, y
  eso es un proyecto aparte con su propio ciclo de publicación en tiendas.

## 5. Credenciales: no hay alta automática

> *«API keys can be created in the Plaud Developer Portal under your
> application's API Keys panel. (Apply to become a partner for access to the
> portal.)»*

Hay que **solicitar ser socio** en `dev.plaud.ai/contact`. No hay registro
self-service, ni lista de espera documentada, ni plazo publicado.

Se necesitan tres cosas distintas, y conviene no confundirlas:

| Credencial | Quién la usa | Cómo se obtiene |
| --- | --- | --- |
| `X-Client-Id` | Servidor de ACTA PRO | Portal de desarrollador, tras aprobación |
| `X-Client-Api-Key` | Servidor de ACTA PRO | Igual |
| Token de acceso de usuario | App nativa, para subir audio | `POST /open/partner/users/access-token`, uno por usuario |

**Dónde ponerlas cuando las tenga**, sin pasarlas por el chat: en Netlify, en
*Site configuration → Environment variables*, como `PLAUD_CLIENT_ID` y
`PLAUD_CLIENT_API_KEY`. En local, en `.env.local`. El esquema de entorno ya las
admite y son **opcionales**: sin ellas, la fuente simplemente no está
disponible y nada cambia.

## 6. Condiciones comerciales: es de pago, y el precio no es público

> *«you pay for transcription usage and the number of connected devices»*

No hay tarifas publicadas en las páginas leídas. La FAQ sí aclara que **sus
usuarios no necesitan una suscripción a la app de PLAUD** para usar el SDK.

Sobre licencias: la plantilla es Apache 2.0, pero *«The Plaud SDK binaries ...
are proprietary and distributed under a separate license»*, y el texto de esa
licencia no aparece. Las condiciones de redistribución y de marca **no se
pudieron determinar**.

**Esto choca con la restricción de no contratar servicios.** Avanzar más allá
de lo que hay hoy requiere una decisión suya con coste asociado.

## 7. Lo que sí está construido y probado

### Prueba de conectividad real

Ejecutada el 2026-11-27, **sin credenciales**, contra el host documentado:

| Comprobación | Resultado |
| --- | --- |
| `platform-us.plaud.ai` resuelve | Sí, `104.18.6.192` / `104.18.7.192` |
| `POST /open/partner/ai/transcriptions/` | **HTTP 401** |
| `POST /open/partner/files/upload/generate-presigned-urls` | **HTTP 401** |

**401 y no 404** es el resultado que se quería: significa que el host existe,
que las rutas son correctas y que lo único que falta es la autorización. Si
hubieran devuelto 404, las rutas documentadas estarían mal.

### Adaptador

| Archivo | Qué hace |
| --- | --- |
| `src/lib/plaud/client.ts` | Las dos rutas que corresponden al servidor, con las cabeceras documentadas y la consulta periódica |
| `src/lib/plaud/segments.ts` | Traduce la respuesta al contrato interno `NormalizedSegment` |
| `src/lib/transcription/sources.ts` | Registro de fuentes: qué sabe hacer cada una |

El adaptador está **aislado**: nada fuera de `src/lib/plaud/` conoce a PLAUD.
El resto de ACTA PRO habla `NormalizedSegment`, que es lo que ya produce
Deepgram y lo que acaba en `transcript_segments`.

### El mapeo, con su suposición declarada

**PLAUD no publica la forma de su respuesta.** Consta que es *«speaker-diarized
... in JSON»* y que hay un campo `status`, pero no hay ejemplo: ni nombres de
campo, ni unidad de las marcas de tiempo, ni cómo se identifica al hablante.

El traductor asume `{ segments: [{ start, end, text, speaker?, confidence? }] }`
y, si la forma real no encaja, **falla y dice qué claves recibió** en lugar de
producir segmentos mal alineados en silencio. Un acta con los tiempos corridos
o los hablantes cruzados es peor que un error visible.

También resuelve dos cosas sin esperar a la documentación: detecta si las
marcas vienen en milisegundos —media hora son 1 800 000 ms frente a 1800 s— y
no inventa un hablante cuando no viene ninguno.

Diez pruebas unitarias lo cubren. **Sus datos son sintéticos**, y eso está
escrito en el propio archivo: lo que prueban es el comportamiento del
traductor, incluida su negativa a adivinar, no que la forma supuesta sea la
real.

## 8. Bloqueos, por orden de importancia

1. **El modelo del dispositivo.** Su número de serie empieza por `880`, y ese
   prefijo **no aparece en la tabla de modelos soportados**. Va primero porque
   es el único que puede invalidar el resto: si el `880` no está soportado,
   resolver los demás bloqueos no habilita *ese* aparato.
2. **Credenciales de socio.** Sin aprobación de PLAUD no hay ninguna llamada
   posible, ni para comprobar el punto anterior.
3. **Coste.** Se paga por transcripción y por dispositivo conectado, sin precio
   público. Requiere decisión suya.
4. **Aplicación nativa.** No existe y no se puede sustituir desde la web. Su
   diseño está en [ACTA_PRO_CONNECT.md](ACTA_PRO_CONNECT.md).
5. **Forma de la respuesta.** Hasta ver una auténtica, el traductor funciona
   sobre una suposición declarada.
6. **Transcripción en vivo.** No documentada. Si es un requisito, hoy solo la
   cubre Deepgram.

## 9. Qué le toca a usted, y en qué orden

1. **Solicitar acceso de socio** en `dev.plaud.ai/contact` y preguntar, en el
   mismo mensaje, estas tres cosas:
   - **¿Está soportado un dispositivo cuyo número de serie empieza por `880`?**
     Esta es la pregunta decisiva.
   - El precio: por transcripción y por dispositivo conectado.
   - Si el SDK entrega audio **durante** la grabación, o solo al terminarla.
2. Cuando lleguen las credenciales, ponerlas en Netlify y en `.env.local`
   —nunca en el chat ni en el repositorio—.

Con eso puedo ejecutar una llamada autenticada real y, con una respuesta
auténtica en la mano, confirmar o corregir el mapeo en un solo archivo.

## 10. Deepgram no se toca

Sigue siendo la fuente por defecto, la única que transcribe en vivo y la única
que cubre el recorrido completo sin piezas que ACTA PRO no controle. El
registro de fuentes la devuelve siempre que esté configurada, haya PLAUD o no.
