# Contrato de captura: ACTA PRO ↔ ACTA PRO Connect

> **Estos endpoints son de ACTA PRO, no de PLAUD.** No imitan la API oficial y
> no se parecen a ella: son el contrato entre ACTA PRO y su propia aplicación
> intermediaria. PLAUD no los conoce y no los llama nunca.

Quien los llama es una persona autenticada —hoy desde el navegador, mañana desde
ACTA PRO Connect con la sesión de esa misma persona—. Cada uno comprueba el
acceso a la reunión antes de hacer nada: misma institución y docente responsable
o administración, con la misma función que usa el resto de la aplicación.

---

## 1. Las operaciones

**Son trece**, sobre nueve archivos de ruta.

El recuento ya no es una afirmación de prosa: `tests/unit/capture-contract-sync.test.ts`
coteja esta tabla con los manejadores que existen de verdad y falla si divergen,
en cualquiera de los dos sentidos. Comprobado en negativo: al documentar una
ruta inexistente, falla.

| Método y ruta | Qué hace |
| --- | --- |
| `POST /api/capture/sessions` | Abre una sesión, o devuelve la que ya se abrió con esa clave |
| `GET /api/capture/sessions?meetingId=` | La captura sin terminar de una reunión, si la hay |
| `GET /api/capture/sessions/{id}` | Estado, progreso, vinculación e historial de eventos |
| `DELETE /api/capture/sessions/{id}` | Cancela y libera la reunión |
| `POST /api/capture/sessions/{id}/device` | Vincula un dispositivo autorizado |
| `POST /api/capture/sessions/{id}/recording` | `start` o `stop` con la duración |
| `POST /api/capture/sessions/{id}/audio` | Pide destino privado para subir el audio |
| `PATCH /api/capture/sessions/{id}/audio` | Confirma la transferencia con bytes y huella |
| `POST /api/capture/sessions/{id}/transcription` | Solicita la transcripción |
| `GET /api/capture/sessions/{id}/transcription` | Consulta el progreso |
| `POST /api/capture/sessions/{id}/segments` | Entrega una transcripción obtenida por Connect |
| `POST /api/capture/sessions/{id}/heartbeat` | «Sigo aquí»: distingue una captura viva de una abandonada |
| `POST /api/capture/recover` | Cierra las capturas abandonadas de la institución |

## 2. Los ocho estados

```
disconnected → connecting → connected → recording
             → transferring → transcribing → completed
```

y `failed` desde cualquier punto vivo. Desde `failed` se reintenta **por el
principio**, no por el medio.

La matriz está escrita tres veces a propósito: en `src/lib/capture/state.ts`, en
el disparador `protect_capture_state` de Postgres y en
`connect/ios/ActaProConnect/CaptureState.swift`. **La autoridad es Postgres.**
Un cliente que informe de que transcribe sin haber grabado no lo consigue
aunque llame a la API directamente, y hay una prueba que lo comprueba escribiendo
con el rol de servicio para saltarse la aplicación.

## 3. Decisiones que conviene conocer antes de implementar un cliente

### La clave de idempotencia tiene que sobrevivir a los reintentos

`idempotencyKey` la pone el cliente. Si la regenerara en cada intento, cada
reintento abriría una sesión distinta y no serviría de nada: **hay que guardarla
en disco junto con la reunión, no en memoria.**

Un reintento devuelve `200` con `creada: false` y la misma sesión. La primera vez
devuelve `201` con `creada: true`.

### Una sola captura sin terminar por reunión

Lo impide un índice único parcial, y tiene una consecuencia deliberada: una
sesión abandonada bloquea la reunión. De eso se encarga `POST
/api/capture/recover`, que exige rol de administración y solo alcanza a la propia
institución.

#### Recuperación y facturación

Las rutas de sesión admiten la cookie web o un token Bearer verificado por Supabase Auth. El repositorio usa esa misma identidad para las lecturas con RLS. El propietario envía un heartbeat autenticado cada cinco minutos. El barrido administrativo clasifica grabaciones inactivas durante ocho horas en `grabacionesPorRevisar`. Una grabación sin conexión puede reanudarse incluso después de ese plazo. Las transcripciones pendientes también requieren revisión. En otros estados, el cierre compara la versión temporal leída con la actual y cede si hubo actividad concurrente.

La reserva y su asiento en `audit_logs` se confirman en la misma transacción antes de solicitar trabajo. Un POST concurrente recibe 409. Si se pierde la respuesta, GET devuelve `resultado_incierto`. Si el identificador ya está guardado, repetir GET consulta el trabajo existente. Un fallo de red durante esa consulta conserva la referencia.

Para reconciliar una reserva PLAUD, el operador autorizado debe verificar con PLAUD que la referencia corresponde exactamente al audio, cuenta e institución del expediente. Si falta evidencia se mantiene en revisión. Con evidencia se puede ejecutar esta actualización parametrizada en una transacción administrativa y exigir exactamente una fila devuelta. El disparador registra la confirmación y el índice único impide asignar el mismo trabajo a dos capturas. Después, usar GET desde la cuenta autorizada.

```sql
UPDATE public.capture_sessions
SET provider_transcription_id = $1, provider_confirmed = true
WHERE id = $2 AND institution_id = $3 AND meeting_id = $4
  AND state = 'transcribing' AND provider = 'plaud'
  AND NOT provider_confirmed AND provider_transcription_id IS NULL
RETURNING id;
```

#### Que `updated_at` no se pueda falsificar es deliberado

Ni con el rol de servicio. Un cliente no puede hacer pasar por vieja una captura
viva para que el barrido la cierre, porque el disparador reescribe la marca en
cada escritura. La consecuencia es que una prueba que necesite envejecer una
fila tiene que desactivar el disparador explícitamente, y eso está escrito en la
propia prueba.

### El audio no pasa por el servidor

Se pide un destino firmado y el cliente sube directamente al almacenamiento
privado. Hacer de intermediario de un archivo grande no añade ninguna garantía
que la URL firmada no dé ya, y el cuerpo que admite una función de Netlify deja
el tope real en unos 4,5 MB —codifica el binario en base64—.

La confirmación **se coteja contra el almacenamiento**. Sin eso, un cliente podría
declarar una transferencia que nunca ocurrió y la sesión avanzaría para pedir
—y pagar— la transcripción de un archivo inexistente. Los bytes se comparan: si
no coinciden, la transferencia quedó a medias.

### Una sola solicitud de transcripción

La segunda se rechaza con `409`. Cada transcripción se paga y un doble clic no
debería costar dos. La columna `provider` solo se escribe al solicitar, así que
encontrarla puesta significa que ya hubo una solicitud.

### PLAUD responde `202`, los demás `200`

PLAUD **no tiene webhooks**: su mecanismo documentado es consultar cada cinco
segundos hasta veinte minutos, y eso no cabe en los treinta segundos que dura una
función sincrónica en este plan. Esperar ahí garantizaría un tiempo agotado justo
en las reuniones largas, que son las que más importan.

Así que `POST .../transcription` con `proveedor: "plaud"` encarga y sale con
`202`. El resultado se recoge en las consultas sucesivas del `GET`, cada una de
las cuales pregunta **una vez** a PLAUD. Deepgram y el simulado terminan dentro
de la petición y devuelven `200` con los segmentos.

### Los segmentos se mandan crudos

`POST .../segments` recibe la respuesta **tal como la devolvió PLAUD**, sin
normalizar. Normalizar en el cliente significaría tener la misma traducción
escrita dos veces, en dos lenguajes, y descubrir que discrepan el día que PLAUD
cambie un nombre de campo. La traducción vive en un solo sitio,
`src/lib/plaud/segments.ts`.

### El número de serie viaja recortado

Solo los **tres primeros dígitos**. El número completo identifica un aparato
concreto y el servidor no lo necesita para decidir si el modelo está soportado,
así que no se pide y no se guarda.

## 4. Los siete eventos, y lo que no son

`device.connected`, `recording.started`, `recording.stopped`,
`audio.transferred`, `transcription.requested`, `transcription.completed`,
`transcription.failed`.

Se guardan en `capture_events`, una tabla **de solo añadir**: sin `UPDATE` ni
`DELETE`, tampoco para el rol de servicio. Llevan identificadores, recuentos y
huellas; **nunca transcripción, nombres de estudiantes ni audio**. El motivo de
un fallo está acotado a 200 caracteres para que no quepa un fragmento de lo que
se dijo.

**Cancelar una captura y barrer una abandonada no emiten evento.** Ninguno de
los siete describe «alguien canceló» ni «esto llevaba horas abandonado», y el
único fallo que contemplan es `transcription.failed`: emitirlo por una
cancelación afirmaría que falló una transcripción que nunca se pidió, una
mentira en el historial que luego alguien leería como un problema del proveedor.

La frontera queda donde corresponde: `capture_events` es lo que pasó con el
aparato y el proveedor; las acciones de las personas van a `audit_logs`, con el
motivo en `failure_reason` para que la pantalla lo pueda enseñar.

Hoy **nadie consume estos eventos fuera de ACTA PRO**: no hay n8n, ni flujos, ni
automatizaciones.

## 5. Por qué `POST .../device` devuelve `409` hoy

Porque no se puede hacer otra cosa honesta. Faltan tres cosas:

1. Que PLAUD confirme que un dispositivo de serie `880` está soportado —su tabla
   solo enumera `881` y `882`—.
2. Las credenciales de socio.
3. ACTA PRO Connect, que es quien habla por Bluetooth. **El servidor no ve el
   dispositivo nunca.**

La respuesta dice cuál de los tres bloquea, para que la pantalla no tenga que
adivinarlo. El orden de comprobación antepone el modelo a las credenciales a
propósito: conseguir acceso de socio no convierte en compatible un aparato que
no lo sea.

El endpoint existe igualmente porque es la pieza que faltará cuando lleguen, y
porque es el sitio donde queda escrito que **no se puede dar un dispositivo por
conectado sin comprobarlo**.

## 6. El proveedor `simulado`

Existe para poder recorrer el flujo completo sin dispositivo y sin credenciales,
y **va rotulado en todas partes**: en la respuesta, en el evento, en la auditoría
y en la columna `provider` de la sesión.

La alternativa era dejar `provider` en NULL durante las pruebas, y es peor: una
fila que no dice de dónde salió su transcripción se lee, meses después, como si
hubiera salido de una reunión. Solo funciona con `DEMO_MODE` activo y no es una
alternativa de producción.
