# Investigación del problema y rediseño del proceso · Acta Pro

**Fecha de corte:** 28 de noviembre de 2026 · **Enfoque:** gestión de reuniones entre docentes y familias.

[Volver al README](../README.md) · [Ver el prototipo web (acceso restringido y sujeto a despliegue)](https://acta-pro.netlify.app/investigacion)

## 1. Pregunta y objetivo de investigación

**Pregunta:** ¿Cómo reducir el trabajo administrativo asociado a las reuniones escolares —antes, durante y después— sin perder precisión, control docente, privacidad ni trazabilidad de los acuerdos?

**Objetivo:** mapear el proceso tradicional **AS-IS**, diseñar el proceso esperado **TO-BE** y validar, mediante una misma reunión simulada, el tiempo empleado, la integridad del acta y el seguimiento de compromisos.

**Metodología:** investigación documental (OCDE, UNESCO, NIST y autoridad de protección de datos de Ecuador), análisis de procesos (AS-IS/TO-BE) y primera simulación de uso. No se trata todavía de un estudio representativo con instituciones educativas ni de una evaluación estadística.

## 1.1. Público objetivo y perfiles de usuario

Acta Pro está dirigido principalmente a **docentes y tutores de instituciones educativas de educación escolar**, inicialmente con enfoque en Ecuador, que realizan reuniones de seguimiento académico, convivencial o de acompañamiento con representantes legales.

| Perfil | Rol | Necesidad principal |
| --- | --- | --- |
| Docentes y tutores | Usuario principal de la aplicación | Agendar, escuchar sin dividir su atención, elaborar actas y dar seguimiento a compromisos. |
| Padres, madres y representantes legales | Usuarios del canal de citas previsto y participantes de la reunión | Acceder a horarios disponibles, conocer los acuerdos y participar en la firma cuando corresponda. |
| Directivos y coordinadores académicos | Interesados institucionales; potenciales decisores de compra | Organizar la gestión documental y contar con evidencia trazable bajo permisos institucionales. |
| Instituciones educativas | Cliente objetivo del modelo de suscripción | Reducir carga administrativa y estandarizar procesos de reuniones. |
| Estudiantes | Beneficiarios indirectos, no usuarios del MVP | Recibir acompañamiento y seguimiento oportuno de los acuerdos educativos. |

**Segmento inicial propuesto:** instituciones escolares con reuniones periódicas entre docentes y familias y procesos de documentación manual o dispersa. El perfil es una hipótesis de segmentación que se deberá contrastar con entrevistas y pilotos; no supone que todos los centros tengan las mismas necesidades. El MVP está orientado al docente; no se afirma que existan paneles específicos para familias o directivos.

**Validación del público objetivo:** entrevistar a docentes y tutores sobre frecuencia de reuniones, tiempo de documentación, herramientas actuales y dificultades; a representantes sobre coordinación y claridad de acuerdos; y a directivos sobre requisitos de adopción, privacidad y gestión institucional. Registrar resultados anonimizados y diferenciar hallazgos observados de hipótesis. La simulación SIM-001 representa un caso docente–representante, no una muestra representativa.

## 2. ¿Qué se encontró?

| Dimensión | Hallazgo respaldado | Implicación para Acta Pro |
| --- | --- | --- |
| Carga administrativa | TALIS 2024 identifica el exceso de tareas administrativas como fuente significativa de estrés docente en numerosos sistemas educativos; la comunicación con familias forma parte de estas demandas. [OCDE, 2025](https://www.oecd.org/en/publications/results-from-talis-2024_90df6235-en/full-report/thriving-in-teaching_340c1305.html) | Analizar todo el ciclo de la reunión, no únicamente la redacción del acta. |
| IA responsable en educación | UNESCO propone un enfoque centrado en las personas, con privacidad y validación humana. [UNESCO, 2023](https://www.unesco.org/en/articles/guidance-generative-ai-education-and-research) | La IA redacta un **borrador**, nunca toma decisiones sobre el estudiante ni reemplaza al docente. |
| Riesgos de IA generativa | El perfil de riesgos de IA generativa de NIST proporciona orientaciones para identificar, gestionar y evaluar riesgos de sistemas de IA. [NIST, 2024](https://www.nist.gov/publications/artificial-intelligence-risk-management-framework-generative-artificial-intelligence) | Requerir revisión del contenido, trazabilidad y controles de seguridad. |
| Datos personales en Ecuador | La Superintendencia de Protección de Datos Personales describe el consentimiento como una de las bases jurídicas posibles para el tratamiento. [SPDP](https://www.spdp.gob.ec/docs/proteccion-de-datos-personales/general/consentimiento/) | Informar finalidades y condiciones, determinar la base jurídica pertinente y exigir autorización de grabación antes de activar el micrófono; revisar el piloto jurídicamente. |

**Alcance de la evidencia:** la investigación contextualiza el problema y sustenta decisiones de diseño; **no demuestra por sí sola** que Acta Pro ahorre tiempo o mejore la exactitud. Eso requiere mediciones de campo. Los datos de la OCDE no son resultados específicos de Ecuador ni del equipo.

## 3. Flujo AS-IS: gestión tradicional (estado actual del proceso estudiado)

![Diagrama AS-IS de Acta Pro](img/problema-as-is.svg)

```mermaid
flowchart TD
    A["Familia solicita reunión por mensajes"] --> B["Docente revisa manualmente su disponibilidad"]
    B --> C{"¿Coincide un horario?"}
    C -->|No| A
    C -->|Sí| D["Se confirma la reunión por mensajes"]
    D --> E["Docente atiende y toma notas simultáneamente"]
    E --> F["Redacta y completa el acta física o digital"]
    F --> G["Recoge firmas y archiva"]
    G --> H["Verifica acuerdos y plazos manualmente"]
```

**Puntos de fricción observados en el mapa del proceso:** intercambio repetido de mensajes para coordinar, división de atención entre conversación y escritura, transcripción posterior y seguimiento disperso de responsables y fechas. Son **hipótesis de mejora** que la validación comparativa debe medir.

## 4. Flujo TO-BE: proceso propuesto con Acta Pro

![Diagrama TO-BE de Acta Pro](img/solucion-to-be.svg)

```mermaid
flowchart TD
    A["Familia solicita cita por WhatsApp, Telegram o chat web"] --> B["Chatbot consulta horarios de atención"]
    B --> C{"¿Confirma la familia?"}
    C -->|No: nueva alternativa| B
    C -->|Sí| D["Crear cita en Google Calendar"]
    D --> E["Docente importa cita a Acta Pro"]
    E --> F{"¿Autorizan grabar todas las personas participantes?"}
    F -->|No| G["Micrófono apagado; registro manual"]
    F -->|Sí| H["Transcripción con identificación de hablantes"]
    H --> I["IA propone borrador y compromisos"]
    G --> J["Docente documenta y revisa"]
    I --> J
    J --> K{"¿Aprueba el docente?"}
    K -->|No, corregir| J
    K -->|Sí| L["Firma, PDF y archivo con huella de integridad"]
    L --> M["Tablero de responsables, fechas y seguimiento"]
```

**Separación entre prototipo y visión:**

- **Documentado en el MVP:** importación desde Google Calendar, consentimiento previo a la grabación, transcripción, borrador con IA, revisión humana, documento firmado y seguimiento de compromisos (sujetos a la configuración e integraciones disponibles).
- **Previsto, aún por validar extremo a extremo:** chatbot para agendamiento por WhatsApp, Telegram y chat de Acta Pro, consulta automática de horas de atención, creación del evento y confirmación de la cita desde cada canal.
- **Contingencia:** si no hay autorización para grabar, no se activa el micrófono; se utiliza registro manual según los procedimientos institucionales. No se inventa una transcripción.

## 5. Comparación del proceso

| Momento | AS-IS | TO-BE | Cómo se verificará |
| --- | --- | --- | --- |
| Antes | Mensajes y revisión manual del horario | Chatbot propone franjas y registra la cita | Minutos entre solicitud y confirmación; pruebas por canal |
| Durante | Escucha y toma de notas simultáneas | Transcripción solo con consentimiento | Exactitud frente a conversación; omisiones |
| Después | Redacción y correcciones manuales | Borrador editable y revisión docente | Minutos de elaboración/revisión; correcciones necesarias |
| Cierre | Firmas y almacenamiento manual | PDF, firmas y huella verificable | Integridad, trazabilidad y permisos |
| Seguimiento | Acuerdos en el acta, control manual | Tablero con responsables, fechas y estados | Porcentaje de acuerdos con seguimiento registrado |

## 6. Validación inicial y métricas pendientes

La prueba **SIM-001**, realizada el **28 de noviembre de 2026**, reproduce una reunión de seguimiento académico en Ciencias Naturales con una representante legal. Según la bitácora del proyecto, se completó un acta física de dos páginas y se registraron tres compromisos. **El acta digital equivalente, la medición de tiempos y la comparación sistemática aún están pendientes.** [Ver evidencia documentada](../README.md#evidencias-de-validación-funcional).

**Protocolo comparativo sugerido:** procesar el mismo caso con ambos flujos; iniciar y detener el cronómetro con criterios idénticos; cotejar los acuerdos, responsables y fechas contra la fuente; registrar errores y correcciones; observar la recuperación del documento y el avance de compromisos. Repetir con casos autorizados y anonimizados antes de atribuir porcentajes de ahorro.

**Hipótesis a validar, no resultado:** pasar de aproximadamente **30 a 5 minutos** de documentación por reunión. Si se comprueba, representaría un ahorro del **83,3 %** en ese tramo específico; no incluye los tiempos de cita, la duración de la conversación ni el seguimiento.

## 7. Privacidad y límites

No publicar nombres, firmas, voces ni datos identificables de estudiantes o representantes. La grabación requiere consentimiento específico de las personas participantes. El tratamiento de información educativa, las transferencias internacionales de datos y los plazos de conservación requieren revisión jurídica e institucional antes de un piloto real. Un acta creada por IA requiere aprobación de un humano; la firma dibujada en pantalla **no equivale automáticamente** a una firma electrónica certificada.

## 8. Fuentes principales

1. OCDE (2025). [*Results from TALIS 2024: Thriving in teaching*](https://www.oecd.org/en/publications/results-from-talis-2024_90df6235-en/full-report/thriving-in-teaching_340c1305.html).
2. OCDE (2025). [*The demands of teaching*](https://www.oecd.org/en/publications/results-from-talis-2024_90df6235-en/full-report/the-demands-of-teaching_0e941e2f.html).
3. UNESCO (2023). [*Guidance for generative AI in education and research*](https://www.unesco.org/en/articles/guidance-generative-ai-education-and-research).
4. NIST (2024). [*AI Risk Management Framework: Generative AI Profile*](https://www.nist.gov/publications/artificial-intelligence-risk-management-framework-generative-artificial-intelligence).
5. Superintendencia de Protección de Datos Personales (Ecuador). [*Consentimiento*](https://www.spdp.gob.ec/docs/proteccion-de-datos-personales/general/consentimiento/).
6. Acta Pro. [Evidencias de validación funcional SIM-001](../README.md#evidencias-de-validación-funcional), [protección de datos](PROTECCION_DATOS.md) y [modelo de negocio](../Acta_Pro_Modelo_de_Negocio.pdf).

---

*Documento público de investigación y diseño del flujo. No contiene datos personales ni certifica resultados aún no medidos.*
