# Auditoría de las seis migraciones pendientes

Estado: **ninguna aplicada en producción.** Las seis están aplicadas y probadas
solo en la pila local.

## 1. Orden de aplicación y dependencias

El orden es el de sus nombres y **no es intercambiable**:

| # | Migración | Depende de |
|---|---|---|
| 1 | `20261130160000_minutes_rectification` | el esquema existente |
| 2 | `20261130161000_rectifying_transitions` | **de la 1**: usa el estado `rectifying` que la 1 añade a la restricción |
| 3 | `20261201030000_minutes_sources_and_agenda_privacy` | **de la 1**: `protect_provenance` llama a `acta_private.minutes_sellada` |
| 4 | `20261202040000_plaud_notes_and_speakers` | el esquema existente y `capture_sessions` |
| 5 | `20261202041000_plaud_content_writer` | **de la 4**: escribe sus tres tablas |
| 6 | `20261202050000_plaud_partial_reimport` | **de la 5**: la redefine |

La 1 y la 2 van juntas o la máquina de estados rechaza `signed → rectifying`
con un `23514`. Eso ocurrió durante el desarrollo y lo cazó la prueba de
integración.

## 2. Compatibilidad con los datos existentes

Comprobado contra la pila local, que tiene 16 actas, 12 firmas manuscritas, 2
documentos y 84 registros de auditoría:

- **`minutes.generator`**: la restricción pasa de `('anthropic','demo')` a
  incluir `resumen_plaud` y `redaccion_humana`. Es un **superconjunto**: ninguna
  fila existente deja de cumplirla.
- **`meetings.status`**: añade `rectifying`. También superconjunto.
- **`meetings.agenda_restricted`**: `boolean not null default false`. Las filas
  existentes quedan en `false`, que es lo correcto.
- **`handwritten_signatures.participant_id`** pierde el `not null` y aparece la
  restricción «exactamente un origen». Las filas anteriores tienen
  `participant_id` y `roster_id` nulo, de modo que la cumplen.
- Todas las columnas nuevas de `minutes` son anulables.

**No hay reescritura de datos** en ninguna de las seis.

## 3. Seguridad, RLS y funciones

| Tabla | Dónde vive | Quién lee | Quién escribe |
|---|---|---|---|
| `minutes_roster` | `public` | la institución, por RLS | solo `service_role` |
| `minutes_provenance` | `public` | la institución, por RLS | solo `service_role`, sin `DELETE` |
| `plaud_recording_notes` | `public` | la institución, por RLS | solo `service_role` |
| `plaud_recording_content` | **`acta_private`** | nadie por la API | solo `service_role` |
| `plaud_transcript_segments` | **`acta_private`** | nadie por la API | solo `service_role` |
| `plaud_outline_blocks` | **`acta_private`** | nadie por la API | solo `service_role` |
| `meeting_agenda_restricted` | **`acta_private`** | nadie por la API | solo `service_role` |
| `plaud_speaker_map` | `public` | la institución, por RLS | solo `service_role` |

Las cuatro tablas de `acta_private` no las expone PostgREST: ningún perfil las
alcanza, tampoco con `select *`. Su contenido solo sale por funciones
`SECURITY DEFINER` con `search_path = ''` que comprueban que quien pregunta es
**el docente responsable de la reunión**, no cualquier perfil del centro.

Por qué esa distinción: la transcripción literal de la reunión real contiene el
nombre completo de un menor junto a su diagnóstico de leucemia, y otros casos
familiares. En `transcript_segments` lo habría podido leer toda la institución.

Cada lectura de contenido confidencial se audita —`plaud.summary_read`,
`plaud.transcript_read`, `plaud.outline_read`, `meeting.agenda_restricted_read`—
con una anotación por persona, reunión y tipo cada cuarto de hora, para que una
pantalla que pagina 1396 intervenciones no llene el historial de ruido.

Todas las funciones nuevas revocan el permiso a `public` y `anon`. Las de
escritura de contenido solo lo conceden a `service_role`.

## 4. Posibles bloqueos de actas firmadas

Es el riesgo más serio y donde conviene mirar con cuidado.

La migración 1 **sustituye `acta_private.protect_finalized_minutes`**. Antes la
protección de un acta colgaba del estado de la reunión; ahora cuelga del
**sellado de la propia fila**: un acta con firmas o con PDF definitivo no admite
`UPDATE` ni `DELETE`, con independencia del estado de la reunión.

Es **estrictamente más fuerte** para un acta firmada: su protección deja de
depender de un campo ajeno a ella. Y sigue bloqueando el `INSERT` cuando la
reunión está en `signed` o `sent`, igual que antes.

Hay un cambio de comportamiento que conviene declarar: ahora también se bloquea
modificar un acta que tenga un PDF definitivo **aunque su reunión esté en
borrador**. Antes se permitía. La aplicación nunca lo hace —la reapertura se
niega por escrito cuando hay firmas o PDF final— pero una manipulación directa
en la base que antes pasaba, ahora no.

Comprobado con 19 pruebas de integración: la v1 firmada no se puede modificar ni
borrar, sus firmas son inmutables, y su PDF conserva su SHA-256 descargado y
recalculado después de abrir la rectificación.

## 5. Plan de respaldo

Antes de aplicar en producción:

1. `node scripts/backup-remote.mjs` — el respaldo que ya se usó el 30 de
   noviembre, con manifiesto de ocho piezas y huellas SHA-256.
2. Comprobar el respaldo con `node scripts/verify-backup.mjs`.
3. Guardar el `supabase_migrations.schema_migrations` previo, para saber el
   punto exacto de partida.

## 6. Plan de reversión

En `docs/REVERSION_PLAUD_RECTIFICACION.sql`. **No es una migración y no vive en
`supabase/migrations` a propósito**: si estuviera ahí se aplicaría sola.

Se ha ejecutado en seco contra la pila local, dentro de una transacción
deshecha. Resultado:

```
plaud_recording_notes existe: NO (revertida)
minutes_roster existe:        NO (revertida)
actas conservadas:            16
firmas manuscritas:           12
documentos:                   2
registros de auditoría:       84
reuniones en rectifying:       0
migraciones de las seis:       0
```

Tras el `ROLLBACK` la base quedó intacta, con sus 1396 intervenciones.

Qué destruye la reversión, dicho sin rodeos: el contenido de PLAUD importado, la
correspondencia de voces, la procedencia de las actas que no nacieron del
generador y el listado de firmantes de las rectificatorias. Por eso el guion
**se niega a seguir** si encuentra datos que destruiría y no se le ha autorizado
expresamente.

Qué no destruye: ninguna acta, firma, documento ni registro de auditoría. Las
actas rectificatorias se conservan como versiones normales; pierden su vínculo y
su motivo, no su existencia. La agenda trasladada se devuelve a `meetings.agenda`
antes de retirar la tabla privada — eso sí, **vuelve a ser legible por toda la
institución**, que es justo lo que se quería evitar.

Y la reversión deja la protección del acta **más débil** que la que retira,
porque vuelve a depender del estado de la reunión.

## 7. Condiciones para desplegar en producción

Todas son necesarias:

1. **Respaldo hecho y verificado** (punto 5).
2. **Autorización explícita** de las seis migraciones, nombrándolas.
3. Aplicarlas **en orden**, de una sola vez: la 1 sin la 2 deja la rectificación
   inoperante.
4. Después de aplicarlas, comprobar el esquema en remoto antes de desplegar el
   código.
5. Decidir qué hacer con `institutions.handwriting_authorized`, que nace en
   `false`: sin activarlo, la firma manuscrita se niega con «Firma presencial no
   autorizada».
6. Si se quiere un entorno de prueba aislado, **hace falta crearlo antes**: hoy
   no existe (ver abajo).

## 8. El entorno de previsualización no está aislado

Comprobado: las 25 variables del sitio de Netlify están en contexto `all`. Un
Deploy Preview usa **el mismo Supabase, la misma clave de Deepgram y la misma de
Anthropic que producción**.

Consecuencias:

- Una previsualización sirve para revisar la **interfaz**, no para probar el
  flujo: cualquier acción escribiría en producción y gastaría crédito real.
- Como las migraciones no están en producción, los paneles de PLAUD y la
  rectificación **no aparecerán** en la previsualización: el código tolera las
  tablas ausentes y devuelve listas vacías.

Para tener una previsualización de verdad aislada haría falta un segundo
proyecto de Supabase y variables en contexto `deploy-preview`. Eso es una
decisión de coste y de alcance, no algo que se pueda improvisar.

Mientras no exista, **la validación de los flujos se queda en local**, donde ya
está hecha: 271 pruebas unitarias, 167 de integración y el recorrido de extremo
a extremo en navegador.
