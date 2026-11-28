# ACTA PRO Connect: la aplicación intermediaria

> **Estado: diseño y contratos. La aplicación no existe todavía.**
> Lo que sí existe y está probado es la mitad que vive en ACTA PRO: la máquina
> de estados, los contratos de eventos, las tablas con su aislamiento y sus
> guardas. Esta página explica qué falta del otro lado y por qué.

---

## 1. Por qué tiene que existir

El SDK de PLAUD es **solo iOS y Android**, con binarios que exigen dispositivo
físico. ACTA PRO es una aplicación web: no puede emparejarse por Bluetooth con
el dispositivo. No hay forma de evitarlo desde el navegador.

Connect es una pieza delgada: conecta con el PLAUD, graba, sube el audio y le
cuenta a ACTA PRO por dónde va. **No muestra actas, no edita, no firma.** Todo
lo que tenga que ver con el acta se queda en ACTA PRO, donde ya están las
reglas, la auditoría y el aislamiento institucional.

## 2. React Native frente a Swift y Kotlin

La pregunta importa porque condiciona semanas de trabajo. Los hechos:

| | React Native | Swift + Kotlin |
| --- | --- | --- |
| El SDK de PLAUD | Binarios nativos: `.framework` y `.aar`. **Hay que escribir un puente nativo igualmente** | Se usa directamente |
| Punto de partida | Ninguno | PLAUD publica una plantilla con **todas** las capacidades, Apache 2.0 |
| BLE, audio en segundo plano, hotspot | Todo pasa por el puente | Nativo |
| Código a mantener | Uno en JS **más** dos puentes nativos | Dos, pero delgados |

**Recomendación: empezar por la plantilla nativa de PLAUD.**

El argumento habitual a favor de React Native —un solo código— aquí casi
desaparece: como el SDK es nativo, habría que escribir Swift y Kotlin de todos
modos, y además el puente. Para una aplicación cuyo único trabajo es
conectividad, el puente es coste puro.

El argumento en contra conviene decirlo también: **dos bases de código se
mantienen peor que una**. Si Connect creciera hasta tener interfaz propia,
pantallas y lógica de negocio, la balanza se invertiría. La recomendación vale
mientras la aplicación siga siendo lo que aquí se describe: delgada.

## 3. Qué debe hacer, y qué parte ya está resuelta

| Capacidad | Dónde vive | Estado |
| --- | --- | --- |
| Autenticarse con la cuenta de ACTA PRO | Connect ↔ Supabase Auth | Mecanismo existente; el cliente Swift ya manda la sesión |
| Buscar dispositivos PLAUD | Connect, SDK | **Falta**: protocolo declarado, sin implementación |
| Emparejar | Connect, SDK | **Falta**: necesita el SDK |
| Asociar a una reunión activa | Contrato con ACTA PRO | **Hecho**: `POST /api/capture/sessions` |
| Iniciar y detener grabación | Connect, SDK + ACTA PRO | Registro **hecho**; el control del aparato falta |
| Mostrar estado de conexión y grabación | Ambos | **Hecho**: ocho estados y pantalla real |
| Transferir audio de forma segura | Connect → almacenamiento privado | **Hecho** del lado del servidor, con verificación |
| Enviar al proveedor de transcripción | ACTA PRO | **Hecho**: PLAUD, Deepgram y simulado |
| Comunicar el progreso | Eventos | **Hecho**: siete eventos, de solo añadir |

El contrato completo, con las decisiones de diseño y sus motivos, está en
[CONTRATO_CAPTURA.md](CONTRATO_CAPTURA.md). El esqueleto de la aplicación y sus
bloqueos, en [`connect/README.md`](../connect/README.md).

## 4. El contrato, que es lo que sí está construido

### Ocho estados, vigilados por la base

```
disconnected → connecting → connected → recording
             → transferring → transcribing → completed
```

y `failed` desde cualquier punto vivo.

No es una enumeración decorativa: un disparador de PostgreSQL rechaza las
transiciones imposibles. Una aplicación móvil que informe de que está
transcribiendo sin haber grabado **no lo consigue**, aunque lo intente por la
API. Diecisiete comprobaciones SQL lo verifican.

Dos reglas que merecen explicación:

- **No se vuelve atrás desde `recording`.** Hubo una reunión y hay material;
  retroceder en silencio lo perdería.
- **Desde `failed` se reintenta por el principio**, no por el medio. Reintentar
  la transferencia sin volver a conectar es lo que deja sesiones colgadas.

### Una sola captura sin terminar por reunión

Un índice único parcial lo impide. Es la protección contra pagar dos
transcripciones del mismo audio, y tiene una consecuencia deliberada: una
sesión abandonada bloquea la reunión hasta que la recuperación periódica la
marque como fallida.

### Idempotencia

Cada sesión lleva una `idempotency_key` del cliente, única por reunión. Connect
reintentará cuando se le caiga la red —pasará—, y sin esto cada reintento
abriría una sesión nueva.

### Eventos que no llevan contenido

Siete eventos (`device.connected`, `recording.started`, `recording.stopped`,
`audio.transferred`, `transcription.requested`, `transcription.completed`,
`transcription.failed`), validados con Zod y guardados en una tabla **de solo
añadir**: ni `UPDATE` ni `DELETE`, tampoco para el rol de servicio.

Llevan identificadores, recuentos y huellas. **Nunca transcripción, nombres de
estudiantes ni audio.** El motivo de un fallo está acotado a 200 caracteres
para que no quepa un fragmento de lo que se dijo. Si algún día estos eventos
salen hacia un sistema externo, lo que salga no debe ser material que no pueda
salir.

Hoy **nadie los consume fuera de ACTA PRO**: no hay n8n, ni flujos, ni nada
escuchando desde fuera.

## 5. La interfaz de desarrollo, marcada como simulación

Mientras no haya credenciales ni dispositivo confirmado, lo que se puede
ejercitar es la máquina de estados con datos sintéticos. Las pruebas lo dicen
en su propio encabezado:

> *Todo lo de aquí es simulado: no hay dispositivo, no hay SDK y no hay
> credenciales. Lo que se comprueba es la lógica que gobernará la captura
> cuando los haya, no que un PLAUD funcione.*

**No hay ninguna simulación que finja una conexión exitosa con hardware.** La
fuente PLAUD se reporta como no disponible y dice exactamente qué falta.

## 6. Qué falta para la primera grabación física

Por orden, y siendo claro sobre de quién depende cada cosa:

| # | Qué falta | De quién depende | Estado |
| --- | --- | --- | --- |
| 1 | **Confirmar que un dispositivo de serie `880` está soportado** | PLAUD Developer | Pendiente |
| 2 | Credenciales de socio (`PLAUD_CLIENT_ID`, `PLAUD_CLIENT_API_KEY`) | PLAUD Developer | Pendiente |
| 3 | Aceptar el coste: se paga por transcripción y por dispositivo conectado | Decisión suya | Pendiente |
| 4 | **Un Mac con Xcode.** Este proyecto se desarrolla en Windows | Equipo | Pendiente |
| 5 | Implementar `DeviceBridge` contra `PlaudBleSDK.framework` | Desarrollo, tras 1–4 | Pendiente |
| 6 | Rutas HTTP de ACTA PRO para que Connect informe | Desarrollo | **Hecho** |
| 7 | Subida del audio al bucket privado, con verificación | Desarrollo | **Hecho** |
| 8 | Selector de fuente en la interfaz web | Desarrollo | **Hecho** |
| 9 | Confirmar la forma real de la respuesta de transcripción | Una llamada autenticada | Pendiente |

**Los cuatro primeros no dependen de programar.** Mientras el 1 no se resuelva,
el 5 puede ser trabajo perdido para *este* aparato concreto.

El 4 merece una nota: **nada del Swift de `connect/` se ha compilado**, porque
aquí no hay Xcode. No está «probado en iOS» ni «validado»; se escribió contra la
documentación pública y se revisó a mano. Lo único de esa carpeta que sí está
verificado es el contrato con el servidor, que no depende del SDK ni del aparato
y que una prueba comprueba leyendo los archivos Swift de verdad.

## 7. Lo que no se ha hecho, y por qué

- **No se ha implementado `DeviceBridge`.** Es la única pieza que toca el SDK, y
  escribirla a ciegas contra una API que nadie ha leído parecería progreso sin
  serlo: habría que rehacerla entera el día que llegue el SDK de verdad, y
  mientras tanto daría la impresión de que falta menos de lo que falta.
- **No se ha compilado nada de Swift.** No hay Xcode en esta máquina.
- **No hay ingeniería inversa del Bluetooth**, ni análisis del protocolo del
  dispositivo, ni uso de vías no documentadas. Si el SDK oficial no está
  disponible, la respuesta es esperarlo, no rodearlo.
- **No se simula ninguna conexión con hardware.** La pantalla de PLAUD no tiene
  modo demostración, ni dispositivo de ejemplo, ni botón que la ponga en
  «grabando». Los controles de grabación física están deshabilitados y dicen qué
  falta.
- **No hay n8n, ni flujos, ni automatizaciones.** Los contratos de eventos
  existen para cuando los haya; hoy nadie los consume fuera de ACTA PRO.
- **No se ha tocado Deepgram, ni el sistema de firmas, ni producción**, y las
  migraciones están aplicadas **solo en local**.
