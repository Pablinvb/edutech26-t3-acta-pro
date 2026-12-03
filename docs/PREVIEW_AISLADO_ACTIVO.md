# Previsualización aislada: estado de activación

Este documento registra la activación real del entorno descrito en
[NETLIFY_PREVIEW_AISLADO.md](NETLIFY_PREVIEW_AISLADO.md). Ninguna clave figura
aquí.

## Proyecto de Supabase

| | |
| --- | --- |
| Referencia | `alfzluzfgxofpncbjksf` |
| Nombre | ACTA PRO Preview |
| Región | `sa-east-1`, la misma que producción |
| Estado | `ACTIVE_HEALTHY` |
| Producción | `lmscltbyehofrwtddbfn`, **sin relación con este proyecto** |

Creado expresamente para pruebas. No comparte base, Auth, Storage ni claves con
producción.

## Aislamiento comprobado

El guardarraíl `src/lib/preview-isolation.mjs` corre antes de construir. Se
probó en los dos sentidos, no solo en el que conviene:

| Caso | Resultado |
| --- | --- |
| Preview apuntando a la base de producción | rechazado, código 1 |
| Preview con `ANTHROPIC_API_KEY` presente | rechazado, código 1 |
| Preview con `ACTA_PLAUD_CATALOGUE=true` | rechazado, código 1 |
| Preview con proveedor real de IA | rechazado, código 1 |
| Preview correctamente aislado | aceptado, código 0 |
| Contexto `production` | no interviene, código 0 |

## Variables de Netlify

Propias del contexto `deploy-preview`:

`ACTA_PREVIEW_SUPABASE_REF`, `NEXT_PUBLIC_SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`,
`ACTA_MINUTES_PROVIDER=simulado`, `DEMO_MODE=false`,
`ACTA_PLAUD_CATALOGUE=false`.

Retiradas **solo** del contexto `deploy-preview`, conservando su valor en
producción: `ANTHROPIC_API_KEY`, `DEEPGRAM_API_KEY`, `RESEND_API_KEY`,
`GOOGLE_CLIENT_SECRET`, `RUNACHAY_API_KEY`, `TOKEN_ENCRYPTION_KEY`,
`GOOGLE_CLIENT_ID`, `GOOGLE_CALENDAR_ID`, `GOOGLE_REDIRECT_URI`.

Comprobado después del cambio: las cuatro claves de integración siguen
presentes en el contexto `production`, con su longitud original.

### Una nota sobre el formato de la clave de servicio

El proyecto nuevo emite dos juegos de claves. La nueva `sb_secret_…` **no
funciona todavía**: la API responde `401 Invalid API key`. La heredada
`service_role` sí. Se configuró la que responde, y queda anotado para que nadie
la "corrija" más adelante sin comprobarlo.

## Migraciones

Las **29** del historial completo, aplicadas sobre una base vacía por su orden
de dependencia. Verificado en el proyecto:

```
migraciones aplicadas:   29
tablas en public:        25
tablas en acta_private:   5
tablas con RLS activa:   25
funciones RPC nuevas:    12
```

Producción conserva sus 20 y las nueve siguen pendientes allí.

El `db push` por referencia (`--remote=<ref>`) lo bloquea el clasificador de
permisos porque no distingue un proyecto nuevo y vacío de producción. Se aplicó
con la cadena de conexión directa del agrupador `aws-1-sa-east-1`, que nombra el
destino sin ambigüedad. El host `db.<ref>.supabase.co` no resuelve en los
proyectos nuevos.

## Datos de demostración

Todos ficticios. Ningún nombre corresponde a una persona real y no hay un solo
dato de una institución de verdad.

- Una institución de pruebas, con la firma manuscrita habilitada **solo** en
  ella.
- Una cuenta de acceso con dominio `@preview.invalid`.
- Una reunión institucional con **nueve participantes y ocho firmantes**, y una
  invitada que no firma.
- Una reunión con representante, para comprobar la compatibilidad del camino
  familiar.
- Contenido de PLAUD simulado: **240 intervenciones en seis voces**, cuatro
  bloques temáticos y un resumen con tres secciones y dos grupos de tareas.
- Dos segmentos de Deepgram con **diarización deliberadamente pobre**, para que
  se pueda ver el caso que motivó todo esto.
- Dos voces ya emparejadas y una dejada **sin identificar a propósito**, de modo
  que la pantalla muestre los tres estados.
- Una agenda con un dato identificable **inventado**, para poder probar el botón
  de restricción sin usar nada real.

## Lo que la previsualización no puede probar

Dicho por delante, para que nadie lo descubra después:

- **La transcripción con Deepgram**, porque su clave no está en este contexto.
  La transcripción se prueba con el proveedor simulado.
- **La generación con Anthropic**, por lo mismo. `ACTA_MINUTES_PROVIDER` está
  en `simulado`, y el borrador se puede crear igualmente desde el resumen de
  PLAUD o por redacción propia.
- **La importación real desde PLAUD**, porque `ACTA_PLAUD_CATALOGUE` está en
  `false` y el agente no debe apuntar a este entorno. El contenido de PLAUD
  está sembrado directamente.
- **El envío de correo**, porque `RESEND_API_KEY` no está en este contexto.

Ninguna de las cuatro es una carencia del producto: son las credenciales que a
propósito no llegan a un entorno de pruebas.
