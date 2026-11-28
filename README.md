# ACTA PRO

**Menos trámites. Más educación.**

Plataforma con inteligencia artificial que convierte notas y grabaciones de
reuniones en actas digitales, organizando acuerdos, responsables y compromisos.

Convierte una reunión escolar grabada **con consentimiento** en un borrador de
acta objetivo, editable, firmado y trazable.


> ACTA PRO produce **evidencia institucional trazable**. No otorga validez legal
> automática ni sustituye una firma electrónica certificada. La validez del
> documento depende de las políticas de la institución y de la normativa
> aplicable.

[Problema](#problema) · [Solución](#solución) · [Público objetivo](#público-objetivo) · [Investigación y flujos](#investigación-y-flujos-de-proceso) · [Cómo funciona](#cómo-funciona) · [Evidencias](#evidencias-de-validación-funcional) · [Arquitectura](#arquitectura-del-mvp)

## Problema

Antes de la reunión, el docente intercambia mensajes con la familia y contrasta los horarios propuestos con sus horas de atención. Durante el encuentro, debe escuchar y tomar notas a la vez. Después, redacta el acta y revisa qué acuerdos siguen pendientes. **El tiempo administrativo se acumula desde la solicitud de la cita hasta el seguimiento del último compromiso.**

### Diagrama de flujo AS-IS

![Gestión tradicional de reuniones](docs/img/problema-as-is.svg)

## Solución

**Acta Pro** acompaña al docente desde la coordinación de la cita hasta el seguimiento de los acuerdos. En el flujo propuesto, un chatbot ayuda a la familia a elegir un horario de atención y registra la cita en Google Calendar. El docente importa el encuentro a Acta Pro y, con el consentimiento de quienes participan, obtiene una transcripción. La IA prepara un borrador que el docente puede contrastar con lo dicho, corregir y aprobar antes de la firma. Cada compromiso queda asociado a un responsable y una fecha.

### Diagrama de gestión inteligente con Acta Pro (TO-BE)

![Gestión inteligente con Acta Pro](docs/img/solucion-to-be.svg)

<details>
<summary>Ver la ilustración original del problema y la solución</summary>

![Las dificultades para documentar una reunión escolar y la respuesta de Acta Pro](docs/img/problema-solucion.svg)

*La verificación por correo que aparece en la imagen corresponde al flujo de firma verificada cuando está habilitado.*

</details>

## Investigación y flujos de proceso

### Público objetivo

Acta Pro está dirigido principalmente a **docentes y tutores de instituciones educativas de educación escolar**, inicialmente con enfoque en Ecuador, que realizan reuniones de seguimiento académico, convivencial o de acompañamiento con representantes legales.

| Perfil | Rol | Necesidad principal |
| --- | --- | --- |
| Docentes y tutores | Usuario principal de la aplicación | Agendar, escuchar sin dividir su atención, elaborar actas y dar seguimiento a compromisos. |
| Padres, madres y representantes legales | Usuarios del canal de citas previsto y participantes de la reunión | Acceder a horarios disponibles, conocer los acuerdos y participar en la firma cuando corresponda. |
| Directivos y coordinadores académicos | Interesados institucionales; potenciales decisores de compra | Organizar la gestión documental y contar con evidencia trazable bajo permisos institucionales. |
| Instituciones educativas | Cliente objetivo del modelo de suscripción | Reducir carga administrativa y estandarizar procesos de reuniones. |
| Estudiantes | Beneficiarios indirectos, no usuarios del MVP | Recibir acompañamiento y seguimiento oportuno de los acuerdos educativos. |

**Segmento inicial propuesto:** instituciones escolares con reuniones periódicas entre docentes y familias y procesos de documentación manual o dispersa. La encuesta docente aporta evidencia inicial de aceptación en el grupo estudiado; la segmentación comercial y las necesidades de otros actores deberán contrastarse con entrevistas y pilotos; no supone que todos los centros tengan las mismas necesidades. El MVP está orientado al docente; no se afirma que existan paneles específicos para familias o directivos.


**¿Qué investigamos?** Analizamos cómo se coordinan, documentan y supervisan las reuniones entre docentes y familias. La revisión documental se apoya en el estudio [TALIS 2024 de la OCDE](https://www.oecd.org/en/publications/results-from-talis-2024_90df6235-en/full-report/thriving-in-teaching_340c1305.html) sobre trabajo y bienestar docente, las orientaciones de [UNESCO](https://www.unesco.org/en/articles/guidance-generative-ai-education-and-research) y [NIST](https://www.nist.gov/publications/artificial-intelligence-risk-management-framework-generative-artificial-intelligence) para un uso responsable de la IA y la [SPDP de Ecuador](https://www.spdp.gob.ec/docs/proteccion-de-datos-personales/general/consentimiento/) en materia de consentimiento y protección de datos.

### Investigación de mercado con docentes · Validación de aceptación inicial

En noviembre de 2026, el equipo documentó una encuesta descriptiva dirigida a la planta docente completa de Primaria y Secundaria (83 docentes), mediante dos preguntas cerradas (Sí/No). El objetivo fue conocer la aceptación de un agente IA como asistente administrativo para gestionar la agenda de reuniones y elaborar actas, así como la percepción de intrusión en la agenda académica. Respondieron 55 docentes (66,3 % de la planta); la fecha exacta y la modalidad de aplicación están pendientes de completar en el informe. No hubo muestreo aleatorio.

| Indicador | Primaria | Secundaria | Total |
| --- | ---: | ---: | ---: |
| Población docente | 38 | 45 | 83 |
| Respondieron | 22 | 33 | 55 |
| Participación | 57,9 % | 73,3 % | 66,3 % |
| Aceptarían el agente IA | 22/22 (100 %) | 33/33 (100 %) | **55/55 (100 %)** |
| Lo consideran intrusivo | 0/22 (0 %) | 0/33 (0 %) | **0/55 (0 %)** |
| No respondieron | 16 | 12 | 28 |

**Hallazgos:** todos los respondientes de ambos niveles aceptarían la propuesta y ninguno la considera intrusiva en el manejo de su agenda académica. El informe registra un intervalo exacto de Clopper–Pearson al 95 % de 93,5–100 % para aceptación y 0–6,5 % para intrusión entre respondientes, bajo los supuestos del análisis; estos intervalos no corrigen el sesgo de no respuesta. La diferencia de participación por nivel no fue estadísticamente significativa (Fisher, p = 0,17).

**Implicaciones para Acta Pro:** existe apertura declarada hacia el agente como asistente administrativo. El diseño debe mantener la autonomía docente (revisión y aprobación del acta), la transparencia sobre grabación y datos, y el acompañamiento durante la implementación. El informe interpreta los resultados como aceptación temprana desde los marcos de cambio emocional y ADKAR; no se midieron emociones ni motivos de aceptación directamente.

**Límites de la evidencia:** 28 docentes (33,7 %) no respondieron; su opinión es desconocida. La aceptación confirmada corresponde al 66,3 % de la planta completa. La encuesta mide intención declarada, no uso real, disposición a pagar ni ahorro de tiempo; solo incluye docentes y no evalúa específicamente la aceptación de grabaciones, el tratamiento de datos o los costos. El informe advierte posibles sesgos de deseabilidad social y redacción favorable. No se generalizan los resultados a todas las instituciones.

**Siguientes pasos:** contactar a quienes no respondieron, ampliar el cuestionario con escalas de utilidad, facilidad, confianza y comodidad con la grabación, incorporar preguntas abiertas y recoger las perspectivas de familias, Mentoría, Planificación y Auditoría, y Dirección Académica. En el piloto, medir actas generadas, minutos por acta y uso sostenido a los 30, 60 y 90 días.

> En una encuesta a la planta docente, 55 de 55 docentes que respondieron (66,3 % de la planta) aceptarían un agente IA como asistente administrativo y ninguno lo considera intrusivo en su agenda académica.

**Fuente primaria:** [Informe Investigación Mercado - Docentes (DOCX)](Informe%20Investigacio%CC%81n%20Mercado%20-%20Docentes.docx) — informe completo, ficha técnica, resultados, análisis estadístico, aceptación emocional, limitaciones y recomendaciones.

**Flujo AS-IS (proceso tradicional):** solicitud de cita por mensajes → revisión manual del horario → reunión con toma simultánea de notas → redacción y firma del acta → archivo y seguimiento manual. **Problema identificado:** múltiples tareas administrativas y dificultad para concentrar los acuerdos y sus responsables en un solo recorrido.

**Flujo TO-BE (proceso propuesto):** solicitud por chatbot → consulta de disponibilidad y cita en Google Calendar → importación de la reunión a Acta Pro → consentimiento previo a cualquier grabación → transcripción → borrador con IA → revisión y aprobación docente → firma, PDF y seguimiento de compromisos. **Precisión:** el agendamiento automático por WhatsApp, Telegram y chat web **está previsto y aún necesita validación extremo a extremo**; la importación desde Calendar y el circuito documental están descritos en el MVP.

**Acceso a la investigación y los diagramas:**

- **[Abrir investigación completa y flujogramas AS-IS / TO-BE (GitHub)](docs/INVESTIGACION.md)** — acceso público inmediato, metodología, fuentes, diagramas y comparación de ambos procesos.
- **[Abrir la web visual de investigación de Acta Pro](https://acta-pro.netlify.app/investigacion)** — ruta desarrollada en el proyecto; estará disponible tras su despliegue en Netlify y puede requerir acceso al sitio privado.

**Validación:** la simulación SIM-001 del 28 de noviembre de 2026 cuenta con un acta manual de dos páginas y tres compromisos. La línea base AS-IS ya registra 24,01 minutos administrativos, 8,35 minutos de atención, 0,82 minutos de espera, calidad 9/10, una hoja y dos traslados (DOC-001 / P-001). La comparación digital y el ahorro real siguen **pendientes de medir**. La meta de reducir el tiempo de documentación de 30 a 5 minutos no se presenta como resultado confirmado.

## Cómo funciona

### Antes de la reunión · Agendar una cita

La familia solicita una cita por **WhatsApp**, **Telegram** o el **chat de Acta Pro**. Estos son los tres canales previstos para el asistente de coordinación. El repositorio documenta la importación desde Google Calendar. La validación de cada canal debe cubrir desde el primer mensaje hasta la creación del evento.

| Paso | Qué ocurre |
| --- | --- |
| Solicitud | La familia indica con qué docente desea reunirse y a qué hora le convendría, aunque sea aproximada. |
| Consulta de horarios | El chatbot responde automáticamente. Consulta el horario de atención a familias del docente y propone las franjas disponibles más cercanas a la hora solicitada. |
| Confirmación | La familia elige una de las opciones. Al confirmar la cita, se crea el evento en **Google Calendar**. |
| Preparación | Desde **Acta Pro**, el docente selecciona la cita de Google Calendar y la importa a la aplicación web. Al iniciar la reunión, verifica quiénes participan y solicita su consentimiento para grabar. |

El docente puede preparar la reunión en Acta Pro una vez que la cita figura en su calendario.

```mermaid
flowchart LR
    A["Solicitud de la familia"] --> B["El chatbot propone horarios"]
    B --> C{"¿La familia elige una opción?"}
    C -->|Pide otra hora| B
    C -->|Confirma| D["Cita en Google Calendar"]
    D --> E["El docente importa la cita"]
    classDef etapa fill:transparent,stroke:#21875b
    class A,B,C,D,E etapa
    linkStyle default stroke:#21875b
```

### Durante y después de la reunión · Del consentimiento al seguimiento

**Registro de la reunión**

```mermaid
flowchart LR
    A["Verificar participantes"] --> B{"¿Todos consienten la grabación?"}
    B -->|Pendiente o denegado| C["Mantener el micrófono apagado"]
    B -->|Sí| D["Transcribir e identificar a los hablantes"]
    D --> E["Generar el borrador con referencias"]
    classDef etapa fill:transparent,stroke:#21875b
    class A,B,C,D,E etapa
    linkStyle default stroke:#21875b
```

**Revisión del acta y seguimiento**

```mermaid
flowchart LR
    A["El docente revisa el borrador"] --> B{"¿Aprueba el acta?"}
    B -->|Requiere ajustes| C["Consultar la transcripción y corregir"]
    C --> A
    B -->|Sí| D["Recoger firmas y archivar el PDF"]
    D --> E["Registrar el avance de los compromisos"]
    classDef etapa fill:transparent,stroke:#21875b
    class A,B,C,D,E etapa
    linkStyle default stroke:#21875b
```

**Resultado del MVP.** El PDF firmado queda archivado con una huella de integridad. El tablero muestra el compromiso, su responsable y la fecha acordada para que el docente registre el avance.

<details>
<summary>Ver el flujo técnico completo</summary>

![Del consentimiento al seguimiento, con las etapas de revisión, firma y archivo](docs/img/flujo-acta.svg)

</details>

## Evidencias de validación funcional

### Prueba 01 – Simulación de reunión con representante legal (SIM-001)

**Fecha:** 28 de noviembre de 2026. **Estado:** evidencia manual y mediciones AS-IS registradas; comparación digital pendiente.

Se simuló una reunión de seguimiento académico en Ciencias Naturales para comparar la elaboración tradicional del acta con el flujo propuesto por Acta Pro. Esta validación de uso complementa las pruebas técnicas del MVP y no equivale a un piloto con estudiantes reales.

#### Evidencia 1.1 – Acta manual (AS-IS)

Se completó un acta física de dos páginas. El registro fotográfico muestra datos generales, motivo, antecedentes, desarrollo, tres compromisos con responsables y fechas límite, y registro de asistencia y firmas. La hora de cierre no consta en el documento.

Las dos fotografías están disponibles en poder del equipo; su incorporación al repositorio queda pendiente de anonimización y carga. No se publicarán firmas ni datos personales identificables.

#### Evidencia 1.2 – Acta digital (TO-BE)

Pendiente de documentar el procesamiento del mismo escenario en Acta Pro, la revisión humana del borrador y el seguimiento de compromisos.

#### Evidencia 1.3 – Resultados comparativos

**Registro de mediciones:** DOC-001 / P-001 · modelo AS-IS · primera simulación.

| Indicador | AS-IS (tradicional) | TO-BE (Acta Pro) |
| --- | ---: | --- |
| Tiempo administrativo | 24,01 min | Pendiente de medir |
| Tiempo de atención | 8,35 min | Pendiente de medir |
| Tiempo de espera | 0,82 min | Pendiente de medir |
| Calidad | 9/10 | Pendiente de evaluar |
| Hojas utilizadas | 1 | Pendiente de medir |
| Traslados físicos | 2 | Pendiente de medir |
| Acuerdos registrados en SIM-001 | 3 | Pendiente de verificar |
| Ahorro de tiempo | Línea base | Pendiente de calcular |

**Hallazgo preliminar:** el tiempo administrativo fue aproximadamente 2,88 veces el tiempo de atención. Si las tres categorías temporales no se superponen, suman 33,18 minutos y la gestión administrativa representa el 72,36 % del total.

La medición registra una hoja utilizada; el acta manual consta de dos páginas. No se presupone que página y hoja sean equivalentes ni se confirma el modo de impresión.

Se aplicarán los mismos criterios de medición al modelo TO-BE. Los datos corresponden a una sola simulación y no son generalizables; todavía no se atribuye un ahorro efectivo a Acta Pro.

## Bitácora del proyecto

### Declaración de trabajo previo

Al corte de las 17:00 del 27 de noviembre de 2026, el historial registraba 32 commits. El último de ese período fue [e062743](https://github.com/Pablinvb/edutech26-t3-acta-pro/commit/e062743), a las 14:06. La declaración recoge también, por temas, los 84 commits posteriores al corte: la integración con PLAUD, los niveles de prueba y las correcciones. [Consultar la declaración](PRIOR_WORK.md) · [Ver el historial actualizado](https://github.com/Pablinvb/edutech26-t3-acta-pro/commits/main/)

| Fase | Fechas | Commits | Qué se construyó |
| --- | --- | --- | --- |
| MVP inicial | 17 ago 2026 | 2 | [4cd36cb](https://github.com/Pablinvb/edutech26-t3-acta-pro/commit/4cd36cb), [b34d026](https://github.com/Pablinvb/edutech26-t3-acta-pro/commit/b34d026) — flujo completo de la reunión al acta, identidad visual y seguimiento de acuerdos |
| Despliegue y resiliencia | 13 nov 2026 | 2 | [7a03aad](https://github.com/Pablinvb/edutech26-t3-acta-pro/commit/7a03aad), [6f4248f](https://github.com/Pablinvb/edutech26-t3-acta-pro/commit/6f4248f) — la aplicación sigue siendo utilizable cuando una integración falla |
| Identidad y primera corrección crítica | 24 nov 2026 | 2 | [e28fe30](https://github.com/Pablinvb/edutech26-t3-acta-pro/commit/e28fe30), [9c8730f](https://github.com/Pablinvb/edutech26-t3-acta-pro/commit/9c8730f) — cierre de una RCE y aislamiento del E2E respecto de las credenciales reales |
| Endurecimiento de seguridad | 25 nov 2026 | 12 | [5bcd52e](https://github.com/Pablinvb/edutech26-t3-acta-pro/commit/5bcd52e) … [7b8035e](https://github.com/Pablinvb/edutech26-t3-acta-pro/commit/7b8035e) — firma atómica, retirada de `TRUNCATE`, auditoría infalsificable, idempotencia documental, pruebas de concurrencia |
| Sincronización remota y despliegue | 26 nov 2026 | 7 | [5b2e72f](https://github.com/Pablinvb/edutech26-t3-acta-pro/commit/5b2e72f) … [0934382](https://github.com/Pablinvb/edutech26-t3-acta-pro/commit/0934382) — 9 migraciones aplicadas al proyecto remoto, publicación en Netlify, dos regresiones corregidas |
| Preparación del piloto institucional | 27 nov 2026, 06:25–14:06 | 7 | [703e1be](https://github.com/Pablinvb/edutech26-t3-acta-pro/commit/703e1be) … [e062743](https://github.com/Pablinvb/edutech26-t3-acta-pro/commit/e062743) — aislamiento entre instituciones, identidad de firmantes, generación en segundo plano, CSP, integración continua |

El 28 de noviembre se documentó el recorrido de agendamiento por chatbot y la importación de la cita. [Ver el cambio en el README](https://github.com/Pablinvb/edutech26-t3-acta-pro/commit/07051c4a418c3eeec61628217690bede05d17101).

## Arquitectura del MVP

```mermaid
flowchart TD
    N["Navegador del docente"] --> A["Acta Pro · Next.js en Netlify"]
    N <-->|"Audio y transcripción"| D["Deepgram"]
    A -->|"Token temporal"| N
    A -->|"Generación del borrador"| I["Claude · API de Anthropic"]
    A -->|"Sesiones, compromisos y PDF"| S["Supabase"]
    A -->|"Correo y código de verificación"| R["Resend"]
    B["Chatbot · WhatsApp, Telegram o web"] -.->|"Agendamiento previsto"| G
    G["Google Calendar"] -->|"Reuniones seleccionadas"| A
    classDef app fill:transparent,stroke:#71B1FF
    classDef servicio fill:transparent,stroke:#579FFF
    class A app
    class N,D,I,S,R,G,B servicio
```

| Tecnología | Función en el proyecto |
| --- | --- |
| TypeScript, React y Next.js | Interfaz del docente y rutas de servidor. |
| CSS y Tailwind CSS | Estilos de los componentes y estados visuales de grabación, revisión y verificación. |
| SQL y PostgreSQL en Supabase | Datos institucionales, permisos y reglas de aprobación y firma. |
| JavaScript y Node.js | Scripts de verificación y mantenimiento. |
| GitHub Actions y Netlify | Comprobaciones de integración continua y despliegue de la aplicación. |

La línea discontinua representa el agendamiento descrito por el equipo. La conexión de Google Calendar a Acta Pro permite al docente importar una cita seleccionada.

Deepgram transcribe el audio capturado en el navegador. El diseño del proyecto contempla PLAUD como grabadora opcional, con la conexión directa al MVP pendiente de confirmación. Resend permite enviar el acta y, cuando se habilita la firma verificada, entrega al representante el código necesario para firmar.

## Impacto previsto

El modelo propone una suscripción institucional según el número de docentes y el volumen de actas. El piloto deberá comprobar si el tiempo de documentación se reduce de 30 a 5 minutos por reunión. Para evaluar el chatbot, se medirá por separado cuánto transcurre desde la solicitud de la familia hasta la confirmación de la cita. Con 50 docentes y cuatro reuniones mensuales por docente, el ahorro previsto en documentación equivale a unas **83,3 horas recuperadas al mes**.

## Alcance y responsabilidades

- **No decide nada sobre el estudiante.** Propone un borrador; la redacción
  final es responsabilidad de quien firma.
- **No otorga validez legal.** La firma manuscrita digitalizada es un trazo
  dibujado en pantalla, no una firma electrónica certificada.
- **No conserva el audio.** Se elimina en cuanto termina la transcripción.
- **Acceso al panel.** El docente gestiona las reuniones y actas desde su sesión. La solicitud de cita por chat es un canal de coordinación para la familia y no concede acceso al expediente.

---

## La parte que distingue a este proyecto

La mayor parte del trabajo de las últimas semanas no fue añadir funciones, sino
conseguir que **la autoridad esté en la base de datos y no en la interfaz**:
cada regla que importa se cumple aunque alguien llame a la API directamente con
la clave publicable, sin pasar por la aplicación.

![Dónde está la autoridad: las reglas viven en Postgres](docs/img/arquitectura-seguridad.svg)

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

### Y en la operación diaria

- **Ninguna clave de proveedor llega al navegador.** Deepgram se usa desde el
  cliente con **tokens temporales** emitidos por el servidor.
- **El bucket de documentos es privado**; la descarga pasa por una ruta
  autenticada que comprueba la institución y vuelve a cotejar el `SHA-256`.
- **Row Level Security en todas las tablas** con datos institucionales.
- **Los tokens de Google se guardan cifrados** con AES-256-GCM.
- **Los registros no contienen transcripciones, firmas, correos ni secretos**:
  solo recuentos e identificadores.
- **La transcripción original es inmutable**: las correcciones viven como
  versiones del acta, no reescriben lo que se dijo.
- **Content Security Policy con nonce por respuesta**, verificada en el
  navegador sobre el despliegue.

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

El registro del proyecto recoge **420 comprobaciones** en cuatro bancos principales (156 unitarias, 186 de seguridad SQL, 18 de concurrencia y 60 de integración). La tabla incluye además verificaciones de instalación, restauración y recorridos completos. Estas cifras corresponden al MVP documental. La validación del agendamiento por canal queda pendiente de evidencia en este README.

**608 comprobaciones automatizadas**, todas ejecutadas. Ninguna cifra de aquí
está estimada, y **ninguna consume crédito de ningún proveedor**: los niveles que
sí cuestan dinero están aparte y exigen autorización expresa. El reparto completo,
en [`docs/PRUEBAS.md`](docs/PRUEBAS.md).
| Banco | Resultado |
| --- | --- |
| Unitarias (Vitest) | 224 / 224 |
| SQL de seguridad | 203 / 203 · 10 archivos |
| Concurrencia (dos conexiones reales) | 18 / 18 |
| Integración contra Supabase local | 94 / 94 · 9 archivos |
| └ de ellas, aislamiento entre dos instituciones por la API | 16 / 16 |
| └ de ellas, el recorrido integral de captura hasta el PDF | 15 / 15, doce pasos |
| Paquete Swift de Connect en macOS | 26 / 26 · Swift 6.3.3 |
| Instalación limpia sobre pila desechable | 16 / 16 |
| Restauración del respaldo sobre un Supabase nuevo | 9 / 9 |
| Verificación contra el proyecto remoto real | 16 / 16, residuo cero |
| Recorrido E2E en modo demostración | 1 / 1 |
| Recorrido completo con Supabase local, de la reunión al PDF | 1 / 1, quince pasos |

Las dos filas sangradas **no se suman**: son subconjuntos de las 94 de
integración, y contarlas aparte inflaría la cifra. Fue el error que tuvo este
mismo recuento en una versión anterior del README.

Lo que las pruebas **no** cubren está declarado en
[`docs/SECURITY_TEST_REPORT.md`](docs/SECURITY_TEST_REPORT.md) §8.

---

## Estado del despliegue

Estado recogido en la documentación de despliegue del proyecto.

| Componente | Estado documentado |
| --- | --- |
| Aplicación | Netlify (plan gratuito), con **acceso privado** |
| Base de datos | Supabase, 12 de 12 migraciones aplicadas |
| Integración continua | GitHub Actions, y las comprobaciones **dentro** del comando de construcción: si fallan, no se publica y la versión en pie se queda en pie |

El procedimiento para promover la versión con firma verificada está documentado en [`docs/TRANSICION_FIRMA_VERIFICADA.md`](docs/TRANSICION_FIRMA_VERIFICADA.md),
incluido un procedimiento de recuperación que **no reabre la vía insegura de
firma**.

---

## Ejecutar el MVP en local

Desde una terminal, descargue el repositorio y entre en la carpeta del proyecto.

```powershell
git clone https://github.com/Pablinvb/edutech26-t3-acta-pro.git
cd edutech26-t3-acta-pro
```

```powershell
npm install
```

```powershell
npm run dev
```

Abra <http://localhost:3000>. La aplicación arranca en modo demostración con datos ficticios y un generador determinístico
rotulado como simulación. No hace falta Supabase, Deepgram ni Anthropic.

Para el entorno completo con Supabase local:

```powershell
npx supabase start
```

```powershell
npx supabase migration up
```

---

<details>
<summary>Configuración con APIs reales</summary>

1. Copie el archivo de ejemplo:

```powershell
Copy-Item .env.example .env.local
```

2. Complete las variables y compruebe el formato **sin exponer valores**:

```powershell
npm run check:env
```

### Integraciones indispensables

| Servicio | Para qué | Variables |
| --- | --- | --- |
| Supabase | Autenticación, Postgres y almacenamiento privado de PDF | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` |
| Deepgram | Transcripción en vivo y diarización | `DEEPGRAM_API_KEY` |
| Anthropic | Borrador estructurado del acta | `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` |

### Integraciones opcionales

| Servicio | Para qué | Variables |
| --- | --- | --- |
| Resend | Envío del acta y **código de verificación al representante** | `RESEND_API_KEY`, `EMAIL_FROM` |
| Google Calendar | Importar reuniones programadas | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `TOKEN_ENCRYPTION_KEY` |

> Resend dejó de ser del todo opcional: con la firma verificada activada, el
> código que recibe el representante viaja por correo. **Sin correo no se
> firma.** Mientras la verificación no esté activada, sigue siendo opcional.

Genere la clave de cifrado de tokens (32 bytes en Base64):

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Registre en Google Cloud exactamente estos URI de redirección:

- Desarrollo: `http://localhost:3000/api/integrations/google/callback`
- Producción: `https://SU-DOMINIO/api/integrations/google/callback`

Ponga `DEMO_MODE=false` **solo** cuando las tres integraciones indispensables
estén configuradas. Si falta alguna, la aplicación dirige a
`/settings/integrations` en lugar de continuar con simulaciones silenciosas.

</details>

---

<details>
<summary>Base de datos</summary>

El esquema son **12 migraciones con marca de tiempo**, no tres archivos sueltos:
el historial se reordenó durante el endurecimiento para que `supabase migration
up` pueda aplicarlo en orden y de forma reproducible.

```powershell
npx supabase migration up
```

Con `--remote` apunta al proyecto alojado en lugar de a la pila local. **No use
`db push`**: compara esquemas y puede generar sentencias no previstas;
`migration up` aplica los archivos que ya se probaron.

Los datos ficticios de demostración:

```powershell
npx supabase db execute --file supabase/seed.sql
```

> `seed.sql` **no es autosuficiente**: necesita que exista antes la cuenta de
> autenticación del docente. Su propio encabezado da la sentencia exacta. Es
> un tropiezo que costó una tarde y por eso está escrito ahí.

| Carpeta | Qué contiene |
| --- | --- |
| `supabase/migrations/` | Las 12 migraciones, incluidas RLS, disparadores y funciones |
| `supabase/tests/security/` | 10 archivos, 203 comprobaciones SQL que corren contra la base real |
| `supabase/fixes/` | Correcciones aisladas del historial, cada una con su reversión |

</details>

---

## Comandos

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Desarrollo en modo demostración |
| `npm run verify:ci` | Tipos, estilo y pruebas unitarias |
| `npm run test:security` | 203 comprobaciones SQL contra la base local |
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
tests/                unitarias, integración, E2E y recorrido completo contra Supabase local
docs/                 arquitectura, seguridad, privacidad y despliegue
```

---

## Identidad visual

<img src="docs/img/logotipo-acta-pro.svg" width="200" alt="Acta Pro: colibrí azul marino integrado en una hoja turquesa" />

La **hoja** representa el acta donde quedan registrados los acuerdos de la reunión. Sus líneas forman las alas de un **colibrí**, símbolo de la agilidad que Acta Pro busca aportar al trabajo administrativo del docente. El diseño vincula así el documento con su propósito: facilitar el seguimiento de cada compromiso.

<details>
<summary>Colores, tipografía y componentes de la interfaz</summary>

Tema oscuro institucional: azul marino profundo como fondo, azul eléctrico
`#1F6FEB` como único acento de marca, **verde reservado a lo verificado**,
ámbar a lo que exige revisión humana y rojo a la grabación en curso. Tipografía
Inter. Los tokens viven en `src/app/globals.css` bajo `@theme`; los componentes
no llevan colores literales.

Que el color signifique algo no es decoración: en una pantalla de firmas, saber
de un vistazo qué está verificado y qué espera a una persona es parte de la
información.

Elementos propios de la identidad, implementados como componentes:

- **`LiveWaveform`** — nivel de audio en tiempo real durante la grabación. Solo
  visualiza: lee un `AnalyserNode` y no graba ni envía nada.
- **`StaticWaveform`** — huella visual determinística de cada voz en la pantalla
  de hablantes. No reproduce audio, porque el audio no se conserva.
- **`ProgressRing`** — anillo de cumplimiento de acuerdos. Muestra `—` en lugar
  de `0 %` cuando todavía no hay compromisos: cero y «nada que medir» no son lo
  mismo.
- **`FollowUpBoard`** — tablero de responsables por semana, con avance en un clic.
- **`LiveBadge`** — indicador rojo pulsante de grabación en curso.

Todas las animaciones se desactivan con `prefers-reduced-motion`.

</details>

---

<details>
<summary>Diagnóstico cuando algo no funciona</summary>

```powershell
npm run check:env
```

Comprueba presencia y formato **sin imprimir ningún valor**.

```powershell
npm run test:smoke
```

Golpea las APIs reales y omite lo que no tenga clave. Con la aplicación
levantada, `GET /api/health/integrations` devuelve solo etiquetas de estado,
nunca claves.

Cuatro fallos habituales y cómo se comporta la aplicación ante cada uno:

| Síntoma | Causa | Comportamiento |
| --- | --- | --- |
| «Supabase no responde» | El proyecto está pausado o borrado, o `NEXT_PUBLIC_SUPABASE_URL` tiene una errata. Compruébelo con `nslookup <ref>.supabase.co`: si el dominio no existe, el proyecto tampoco. | Con `DEMO_MODE=true` continúa en memoria y lo advierte en rojo. Con `DEMO_MODE=false` **falla a la vista**: no sustituye datos reales por ficticios. |
| «La clave de Deepgram no tiene permiso para emitir tokens temporales» | La clave autentica pero le falta alcance sobre `/v1/auth/grant`. Cree una con rol de propietario o administrador. | La transcripción en vivo se deshabilita; al finalizar transcribe el audio completo por la ruta pregrabada. |
| El acta sale rotulada «Borrador de demostración» | Falta `ANTHROPIC_API_KEY`. | Usa el generador determinístico **y lo declara en la propia acta**. Nunca presenta como análisis algo que no lo fue. |
| «La generación del borrador superó el tiempo de espera» | La reunión es larga y el modelo no cabe en la ventana de la función. | Devuelve un 504 legible y la reunión **no queda bloqueada**: se puede reintentar. Detalle en [`docs/DEPLOY.md`](docs/DEPLOY.md) §5 ter. |

El botón **Cargar transcripción de demostración** funciona siempre que
`DEMO_MODE=true`, incluso con Deepgram configurado: es el plan B de la
demostración y su respuesta viene marcada como simulada.

</details>

---

## Documentación

| Documento | De qué trata |
| --- | --- |
| [Investigación y flujos AS-IS / TO-BE](docs/INVESTIGACION.md) | Fuentes, metodología, diagnóstico, proceso propuesto y estado de validación |
| [Modelo de negocio](Acta_Pro_Modelo_de_Negocio.pdf) | Propuesta de valor y modelo institucional |
| [`SECURITY_HARDENING.md`](docs/SECURITY_HARDENING.md) | Arquitectura de seguridad y límites honestos |
| [`SECURITY_TEST_REPORT.md`](docs/SECURITY_TEST_REPORT.md) | Qué se probó, y qué **no** |
| [`PROTECCION_DATOS.md`](docs/PROTECCION_DATOS.md) | Carpeta para el piloto: encargados, conservación, derechos |
| [`FIRMAS_E_IDENTIDAD.md`](docs/FIRMAS_E_IDENTIDAD.md) | Qué garantiza una firma y qué no |
| [`TRANSICION_FIRMA_VERIFICADA.md`](docs/TRANSICION_FIRMA_VERIFICADA.md) | Orden de la transición y recuperación segura |
| [`DEPLOY.md`](docs/DEPLOY.md) | Despliegue, límites del plan y errores encontrados |
| [`SUPABASE_MIGRATION_HISTORY.md`](docs/SUPABASE_MIGRATION_HISTORY.md) | Historial y estado del proyecto remoto |
| [`ARCHITECTURE.md`](docs/ARCHITECTURE.md) · [`PRIVACY_CHECKLIST.md`](docs/PRIVACY_CHECKLIST.md) | Arquitectura y privacidad |
| [`PRUEBAS.md`](docs/PRUEBAS.md) | Los cuatro niveles de prueba y cuáles cuestan dinero |
| [`INTEGRACION_PLAUD.md`](docs/INTEGRACION_PLAUD.md) | Capacidades reales de PLAUD, precios y bloqueos |
| [`CONTRATO_CAPTURA.md`](docs/CONTRATO_CAPTURA.md) | Las doce operaciones de captura y sus porqués |
| [`ACTA_PRO_CONNECT.md`](docs/ACTA_PRO_CONNECT.md) | La aplicación intermediaria: diseño y qué falta |
| [`CONNECT_COMPILACION.md`](docs/CONNECT_COMPILACION.md) | Compilar Swift sin Mac, y el SDK de PLAUD |
| [`PRIOR_WORK.md`](PRIOR_WORK.md) | Qué existía antes del corte de las 17:00, y qué vino después |
| [`AI_USAGE.md`](AI_USAGE.md) | Cómo se usó asistencia de IA, con qué reglas y qué salió mal |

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
