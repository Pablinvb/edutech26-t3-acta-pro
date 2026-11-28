# ACTA PRO

Plataforma con inteligencia artificial que convierte notas y grabaciones de
reuniones en actas digitales, organizando acuerdos, responsables y compromisos.

Convierte una reunión escolar grabada **con consentimiento** en un borrador de
acta objetivo, editable, firmado y trazable.

> ACTA PRO produce **evidencia institucional trazable**. No otorga validez legal
> automática ni sustituye una firma electrónica certificada. La validez del
> documento depende de las políticas de la institución y de la normativa
> aplicable.

Español de Ecuador · zona horaria `America/Guayaquil`.

---

## Declaración de trabajo previo

Este repositorio **no se construyó desde cero para esta presentación**. Conviene
decirlo con precisión y con fechas verificables, porque el historial de Git las
conserva y cualquiera puede comprobarlas con `git log`.

**Los 32 commits del proyecto son anteriores a las 17:00 del 27 de noviembre de
2026.** El más reciente, `e062743`, es de ese mismo día a las **14:06**. Después
de las 17:00 no se ha añadido ni una línea de código, de configuración, de
migración ni de pruebas.

| Fase | Fechas | Commits | Qué se construyó |
| --- | --- | --- | --- |
| MVP inicial | 17 ago 2026 | 2 | `4cd36cb`, `b34d026` — flujo completo de la reunión al acta, identidad visual y seguimiento de acuerdos |
| Despliegue y resiliencia | 13 nov 2026 | 2 | `7a03aad`, `6f4248f` — la aplicación sigue siendo utilizable cuando una integración falla |
| Identidad y primera corrección crítica | 24 nov 2026 | 2 | `e28fe30`, `9c8730f` — cierre de una RCE y aislamiento del E2E respecto de las credenciales reales |
| Endurecimiento de seguridad | 25 nov 2026 | 12 | `5bcd52e` … `7b8035e` — firma atómica, retirada de `TRUNCATE`, auditoría infalsificable, idempotencia documental, pruebas de concurrencia |
| Sincronización remota y despliegue | 26 nov 2026 | 7 | `5b2e72f` … `0934382` — 9 migraciones aplicadas al proyecto remoto, publicación en Netlify, dos regresiones corregidas |
| Preparación del piloto institucional | 27 nov 2026, 06:25–14:06 | 7 | `703e1be` … `e062743` — aislamiento entre instituciones, identidad de firmantes, generación en segundo plano, CSP, integración continua |

**Lo único posterior a las 17:00 es este propio README**, escrito para presentar
el trabajo. No describe nada que no estuviera ya construido y probado antes de
esa hora.

Para verificarlo:

```powershell
git log --pretty=format:'%h | %ad | %s' --date=format:'%Y-%m-%d %H:%M'
```

---

## Qué hace

1. La docente abre una reunión con la ficha del estudiante y su representante.
2. Confirma quiénes están presentes.
3. Lee el aviso de tratamiento de datos y **registra el consentimiento de todas
   las personas**. Sin consentimiento, el micrófono no se habilita.
4. Graba desde el navegador con cronómetro, pausa y finalización. La
   transcripción llega en vivo, separada por hablante.
5. Asigna cada hablante detectado a una persona real.
6. La IA propone un borrador con temas, hechos, acuerdos, compromisos y
   seguimiento, **cada uno enlazado a los segmentos de la transcripción que lo
   respaldan**.
7. La docente revisa, corrige, acepta o rechaza sugerencias de lenguaje objetivo
   y **aprueba**. Hasta ese momento el acta es un `BORRADOR`.
8. Docente y representante firman.
9. El sistema genera el PDF, calcula su huella `SHA-256`, lo archiva y registra
   la auditoría.
10. Los acuerdos y compromisos aprobados pasan al **tablero de seguimiento**.

## Lo que **no** hace

- **No decide nada sobre el estudiante.** Propone un borrador; la redacción
  final es responsabilidad de quien firma.
- **No otorga validez legal.** La firma manuscrita digitalizada es un trazo
  dibujado en pantalla, no una firma electrónica certificada.
- **No conserva el audio.** Se elimina en cuanto termina la transcripción.
- **No está abierto a estudiantes ni representantes.** No existe ese rol.

---

## La parte que distingue a este proyecto

La mayor parte del trabajo de las últimas semanas no fue añadir funciones, sino
conseguir que **la autoridad esté en la base de datos y no en la interfaz**:
cada regla que importa se cumple aunque alguien llame a la API directamente con
la clave publicable, sin pasar por la aplicación.

| Problema encontrado | Cómo quedó resuelto |
| --- | --- |
| La firma no era atómica | `sign_minutes()`, una transacción con bloqueo e idempotencia honesta: repetir con contenido distinto **se rechaza** |
| Una reunión podía alcanzar `signed` sin firmas | Precondiciones en el disparador de estado, también en `INSERT` |
| `TRUNCATE` concedido a `anon` y `authenticated`, y **no pasa por RLS** | Retirado. `audit_logs` dejó de ser vaciable |
| La auditoría era alterable | Sin `UPDATE` ni `DELETE`; las acciones sensibles solo nacen de funciones `SECURITY DEFINER` |
| Cada pulsación del generador creaba un documento nuevo | El PDF dejó de incrustar la hora del reloj: huella determinista e índice único parcial |
| Una firma podía acabar respaldando otro texto | Al reabrir se revoca la aprobación y **se descartan las firmas** |
| No constaba quién capturó cada firma | `signed_by` desde `auth.uid()` y `verification_method` por firma |
| Las reuniones largas no daban tiempo a generar el acta | Generación en segundo plano con cola persistente, reintentos y recuperación |

### Dos errores propios, documentados en vez de disimulados

- **Una prueba que aprobaba por el motivo equivocado.** `TRUNCATE` sobre
  `meetings` y `minutes` falla por claves foráneas, no por falta de permiso, de
  modo que esos casos pasaban **incluso con el privilegio concedido**. Solo
  `audit_logs` —sin referencias entrantes— delataba la debilidad.
- **Dos regresiones que llegaron a producción** y las encontró el recorrido
  funcional, no la revisión de código: una consulta que el esquema dejó de
  admitir, y una política de lectura que no podía ver la fila que se estaba
  insertando. Ambas en [`docs/DEPLOY.md`](docs/DEPLOY.md) §5 ter y
  [`docs/SECURITY_HARDENING.md`](docs/SECURITY_HARDENING.md) §7 bis.

---

## Pruebas

**386 comprobaciones automatizadas**, todas ejecutadas. Ninguna cifra de aquí
está estimada.

| Banco | Resultado |
| --- | --- |
| Unitarias (Vitest) | 156 / 156 |
| SQL de seguridad | 186 / 186 · 9 archivos |
| Concurrencia (dos conexiones reales) | 18 / 18 |
| Integración contra Supabase local | 60 / 60 · 7 archivos |
| Aislamiento entre dos instituciones, por la API | 16 / 16 |
| Instalación limpia sobre pila desechable | 16 / 16 |
| Restauración del respaldo sobre un Supabase nuevo | 9 / 9 |
| Verificación contra el proyecto remoto real | 16 / 16, residuo cero |
| Recorrido E2E en modo demostración | 1 / 1 |
| Recorrido completo con Supabase local y Anthropic real | 1 / 1, quince pasos |

Lo que las pruebas **no** cubren está declarado en
[`docs/SECURITY_TEST_REPORT.md`](docs/SECURITY_TEST_REPORT.md) §8.

---

## Estado del despliegue

| | Estado |
| --- | --- |
| Aplicación | Netlify (plan gratuito), con **acceso privado** activo |
| Base de datos | Supabase, 12 de 12 migraciones aplicadas |
| Integración continua | GitHub Actions, y las comprobaciones **dentro** del comando de construcción: si fallan, no se publica y la versión en pie se queda en pie |

Hay un borrador validado pendiente de promover. La transición está preparada y
documentada en [`docs/TRANSICION_FIRMA_VERIFICADA.md`](docs/TRANSICION_FIRMA_VERIFICADA.md),
incluido un procedimiento de recuperación que **no reabre la vía insegura de
firma**.

---

## Arranque rápido, sin ninguna clave

```powershell
npm install
```

```powershell
npm run dev
```

Arranca en modo demostración con datos ficticios y un generador determinístico
rotulado como simulación. No hace falta Supabase, Deepgram ni Anthropic.

Para el entorno completo con Supabase local:

```powershell
npx supabase start
```

```powershell
npx supabase migration up
```

---

## Comandos

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Desarrollo en modo demostración |
| `npm run verify:ci` | Tipos, estilo y pruebas unitarias |
| `npm run test:security` | 186 comprobaciones SQL contra la base local |
| `npm run test:concurrency` | Dos conexiones reales compitiendo |
| `npm run test:integration` | Rutas y repositorio contra Supabase local |
| `npm run test:e2e` | Recorrido completo en modo demostración |
| `npm run test:e2e:local` | Recorrido completo con Supabase local y Anthropic real |
| `npm run verify:clean-install` | Instalación limpia sobre una pila desechable |
| `npm run verify:deployment <url>` | Comprueba un despliegue y busca claves en el paquete del navegador |

---

## Estructura

```
src/
  app/
    (app)/            páginas autenticadas: panel, reuniones, actas, seguimiento
    api/              rutas de servidor: Deepgram, Anthropic, PDF, correo, salud
    login/            autenticación
  components/         interfaz accesible, marca e iconografía
  lib/
    anthropic/        prompt, generación validada y cola de trabajos
    api/              errores, límite de tasa y utilidades HTTP
    crypto/           cifrado de tokens de terceros
    data/             contrato de repositorio + implementaciones demo y Supabase
    deepgram/         streaming en vivo, pregrabado y normalización
    documents/        orquestación idempotente del PDF
    pdf/              documento del acta, huellas y códigos
    schemas/          MinutesSchema y normalización
  proxy.ts            sesión, CSP con nonce y bloqueo de configuración incompleta
netlify/functions/    generación en segundo plano y recuperación programada
supabase/
  migrations/         12 migraciones
  tests/security/     9 archivos de pruebas SQL
  fixes/              correcciones aisladas del historial, con su reversión
scripts/              auditoría remota, respaldo, restauración, verificación
tests/                unitarias, integración, E2E y recorrido contra Supabase real
docs/                 arquitectura, seguridad, privacidad y despliegue
```

---

## Documentación

| Documento | De qué trata |
| --- | --- |
| [`SECURITY_HARDENING.md`](docs/SECURITY_HARDENING.md) | Arquitectura de seguridad y límites honestos |
| [`SECURITY_TEST_REPORT.md`](docs/SECURITY_TEST_REPORT.md) | Qué se probó, y qué **no** |
| [`PROTECCION_DATOS.md`](docs/PROTECCION_DATOS.md) | Carpeta para el piloto: encargados, conservación, derechos |
| [`FIRMAS_E_IDENTIDAD.md`](docs/FIRMAS_E_IDENTIDAD.md) | Qué garantiza una firma y qué no |
| [`TRANSICION_FIRMA_VERIFICADA.md`](docs/TRANSICION_FIRMA_VERIFICADA.md) | Orden de la transición y recuperación segura |
| [`DEPLOY.md`](docs/DEPLOY.md) | Despliegue, límites del plan y errores encontrados |
| [`SUPABASE_MIGRATION_HISTORY.md`](docs/SUPABASE_MIGRATION_HISTORY.md) | Historial y estado del proyecto remoto |
| [`ARCHITECTURE.md`](docs/ARCHITECTURE.md) · [`PRIVACY_CHECKLIST.md`](docs/PRIVACY_CHECKLIST.md) | Arquitectura y privacidad |

---

## Límites y riesgos pendientes

Declarados, no disimulados:

- **La firma manuscrita digitalizada no es una firma electrónica certificada.**
- **Los textos de consentimiento están pendientes de revisión jurídica.** No se
  declara cumplimiento de la normativa de protección de datos: el cumplimiento
  no es una propiedad del software, depende de decisiones y contratos de la
  institución que todavía no existen.
- **El audio y la transcripción salen del país** hacia proveedores externos, sin
  acuerdos de encargo firmados.
- **Quien firma puede no ser quien dice ser.** De ocho riesgos sobre una firma,
  siete están cerrados en la base de datos; este no se cierra solo con código.
- **El derecho de eliminación choca con la inmutabilidad de la evidencia**, y
  esa tensión no la resuelve la técnica.
- **No está habilitado el acceso con datos de estudiantes reales.**
