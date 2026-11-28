<h1 align="center">ACTA PRO · Validation Lab</h1>
<p align="center"><strong>Menos papeles. Más tiempo para educar.</strong></p>
<p align="center">Laboratorio digital de validación del MVP · Estudio de tiempos y movimientos</p>
<p align="center"><img alt="Estado: piloto" src="https://img.shields.io/badge/Estado-Piloto-287D60"><img alt="Método: AS IS / TO BE" src="https://img.shields.io/badge/M%C3%A9todo-AS--IS%20%2F%20TO--BE-287D60"><img alt="Tecnología web estática" src="https://img.shields.io/badge/Arquitectura-Web%20est%C3%A1tica-287D60"></p>

---

> **ACTA PRO resuelve el problema. Validation Lab mide su impacto.**
>
> Herramienta de observación independiente: registra el esfuerzo administrativo real, compara dos métodos y exporta evidencia. No genera actas ni sustituye el producto principal.

[Problema](#01--problema) · [Metodología](#02--metodología) · [Flujos](#03--modelos-de-proceso) · [Plataforma](#04--funcionamiento-del-laboratorio) · [Indicadores](#05--indicadores-de-impacto) · [Aplicación](#06--protocolo-de-campo) · [Arquitectura](#07--arquitectura-y-publicación)

## 01 · Problema

El flujo tradicional descrito por una docente incluye coordinación por Runachay, solicitud de un formato físico en recepción, escritura simultánea durante la reunión, firmas, impresión de copias y entrega a las áreas correspondientes. Algunos detalles relevantes pueden quedar sin registrar. Esta descripción es evidencia cualitativa inicial, no una medición de tiempos.

| Antes de la reunión | Durante la reunión | Después de la reunión |
| :--- | :--- | :--- |
| Solicitud y coordinación | Escuchar, dialogar y escribir | Traslado a la impresora |
| Obtener formato en recepción | Completar datos y acuerdos | Generar copias |
| Preparar los datos | Recoger firmas | Distribuir y archivar |

**Oportunidad:** disminuir tareas administrativas, preservar información relevante y reducir desplazamientos y papel, sin reducir la atención al representante.

## 02 · Metodología

| Componente | Diseño |
| :--- | :--- |
| Enfoque | Estudio piloto comparativo de medidas repetidas |
| Modelado | AS-IS (estado actual) / TO-BE (estado futuro) |
| Técnica | Observación directa y estudio de tiempos y movimientos |
| Variable independiente | Método de gestión documental |
| Indicador principal | Tiempo administrativo activo |
| Indicadores complementarios | Atención, espera, calidad, hojas, traslados y esfuerzo percibido |
| Control | Mismo participante, casos equivalentes, mismos requisitos de entrega |
| Evidencia | Registros cronometrados, lista de cotejo y exportaciones CSV/JSON |

```mermaid
%%{init: {"theme":"base","themeVariables":{"background":"transparent","primaryColor":"#F0FAF5","primaryTextColor":"#153D30","primaryBorderColor":"#288063","lineColor":"#288063","secondaryColor":"#E1F3E9","tertiaryColor":"#FFFFFF","edgeLabelBackground":"#F0FAF5"}}}%%
flowchart LR
 A["Preparar casos<br/>equivalentes"] --> B["Asignar participante<br/>y orden A/B"]
 B --> C["Prueba A<br/>AS-IS"]
 B --> D["Prueba B<br/>TO-BE"]
 C --> E["Evaluar calidad<br/>y recursos"]
 D --> E
 E --> F["Comparar pares<br/>y exportar"]
 classDef highlight fill:#DDF3E7,stroke:#287D60,color:#153D30,stroke-width:2px
 class C,D,F highlight
```

**Hipótesis:** ACTA PRO disminuye el tiempo administrativo activo manteniendo la calidad documental. Debe comprobarse; no se presupone un porcentaje de ahorro.

## 03 · Modelos de proceso

### Prueba A — AS-IS | Gestión tradicional

```mermaid
%%{init: {"theme":"base","themeVariables":{"background":"transparent","primaryColor":"#F0FAF5","primaryTextColor":"#153D30","primaryBorderColor":"#288063","lineColor":"#288063","secondaryColor":"#E1F3E9","tertiaryColor":"#FFFFFF","edgeLabelBackground":"#F0FAF5"}}}%%
flowchart TB
 subgraph P["ANTES · Preparación"]
 direction LR
 A["Coordinar reunión<br/>Runachay"] --> B["Solicitar formato<br/>en recepción"] --> C["Registrar datos<br/>manualmente"]
 end
 subgraph M["DURANTE · Reunión"]
 direction LR
 D["Escuchar y dialogar"] --> E["Documentar conversación<br/>y acuerdos"] --> F["Recoger firmas"]
 end
 subgraph S["DESPUÉS · Distribución"]
 direction LR
 G["Traslado a impresora"] --> H["Generar copias"] --> I["Entregar y archivar<br/>según destinatarios"]
 end
 C --> D
 F --> G
 style P fill:transparent,stroke:#76AE96,color:#287D60
 style M fill:transparent,stroke:#76AE96,color:#287D60
 style S fill:transparent,stroke:#76AE96,color:#287D60
```

Destinatarios según el caso: responsable de la reunión, tutor, DECE e inspección. Se registra el consumo real de hojas, incluido el original.

### Prueba B — TO-BE | Gestión asistida por ACTA PRO

```mermaid
%%{init: {"theme":"base","themeVariables":{"background":"transparent","primaryColor":"#F0FAF5","primaryTextColor":"#153D30","primaryBorderColor":"#288063","lineColor":"#288063","secondaryColor":"#E1F3E9","tertiaryColor":"#FFFFFF","edgeLabelBackground":"#F0FAF5"}}}%%
flowchart TB
 subgraph P["ANTES · Preparación"]
 direction LR
 A["Coordinar y preparar<br/>reunión"] --> B{"¿Consentimiento<br/>para grabar?"}
 B -->|No| C["No grabar<br/>procedimiento alternativo"]
 end
 subgraph M["DURANTE Y DESPUÉS · Documentación"]
 direction LR
 D["Reunión y captura<br/>autorizada"] --> E["Transcripción y<br/>borrador con IA"] --> F{"¿Revisión humana<br/>satisfactoria?"}
 F -->|No| G["Corregir borrador"]
 G --> F
 end
 subgraph S["CIERRE · Entrega"]
 direction LR
 H["Gestionar firmas<br/>disponibles"] --> I["Exportar documento"] --> J["Distribuir y archivar<br/>con acceso autorizado"]
 end
 B -->|Sí| D
 F -->|Sí| H
 style P fill:transparent,stroke:#76AE96,color:#287D60
 style M fill:transparent,stroke:#76AE96,color:#287D60
 style S fill:transparent,stroke:#76AE96,color:#287D60
```

El diagrama TO-BE expresa el flujo objetivo. Durante el piloto se utiliza ACTA PRO real y se registran también las tareas manuales que sigan siendo necesarias. No se atribuye al MVP una integración con Runachay ni una firma certificada no comprobada.

| Punto de dolor | Cambio propuesto | Evidencia |
| :--- | :--- | :--- |
| Formatos físicos | Preparación digital | Tiempo activo |
| Escritura simultánea | Captura consentida y borrador asistido | Tiempo y calidad |
| Copias y traslados | Distribución digital autorizada | Hojas y desplazamientos |
| Información incompleta | Revisión humana del borrador | Lista de cotejo |

## 04 · Funcionamiento del laboratorio

```mermaid
%%{init: {"theme":"base","themeVariables":{"background":"transparent","primaryColor":"#F0FAF5","primaryTextColor":"#153D30","primaryBorderColor":"#288063","lineColor":"#288063","secondaryColor":"#E1F3E9","tertiaryColor":"#FFFFFF","edgeLabelBackground":"#F0FAF5"}}}%%
flowchart TB
 subgraph R["01 · Registro y medición"]
 direction LR
 A["Código de docente<br/>y par comparativo"] --> B["Elegir modelo<br/>AS-IS o TO-BE"] --> C["Cronometrar<br/>por etapas"]
 end
 subgraph Q["02 · Evaluación"]
 direction LR
 D["Verificar calidad<br/>10 criterios"] --> E["Registrar hojas,<br/>traslados y esfuerzo"] --> F["Guardar medición"]
 end
 subgraph O["03 · Resultados"]
 direction LR
 G{"¿Par completo?"} -->|Sí| H["Dashboard<br/>comparativo"]
 G -->|No| I["Completar otro modelo"]
 H --> J["Exportar CSV / JSON"]
 end
 C --> D
 F --> G
 I --> A
 style R fill:transparent,stroke:#76AE96,color:#287D60
 style Q fill:transparent,stroke:#76AE96,color:#287D60
 style O fill:transparent,stroke:#76AE96,color:#287D60
```

| Módulo | Función |
| :--- | :--- |
| Registro | Código anónimo, par, modelo, rol, contexto y orden |
| Tracker | Cronómetros por etapa, sin superponer intervalos |
| Calidad | Diez criterios observables |
| Dashboard | Comparación automática de pares completos |
| Evidencias | Exportar CSV y JSON; importar respaldos |

### Clasificación del tiempo

```mermaid
%%{init: {"theme":"base","themeVariables":{"background":"transparent","primaryColor":"#F0FAF5","primaryTextColor":"#153D30","primaryBorderColor":"#288063","lineColor":"#288063","secondaryColor":"#E1F3E9","tertiaryColor":"#FFFFFF","edgeLabelBackground":"#F0FAF5"}}}%%
flowchart LR
 A["Tiempo observado"] --> B["Administrativo activo<br/>Indicador principal"]
 A --> C["Atención al representante<br/>No se busca reducir"]
 A --> D["Espera operativa<br/>Indicador separado"]
 classDef highlight fill:#DDF3E7,stroke:#287D60,color:#153D30,stroke-width:2px
 class B highlight
```

El observador alterna los cronómetros. La documentación simultánea y la atención se clasifican en intervalos no superpuestos; esta aproximación no mide por sí sola la carga cognitiva.

## 05 · Indicadores de impacto

| KPI | Unidad | Interpretación |
| :--- | :---: | :--- |
| Tiempo administrativo promedio | min | Comparar AS-IS frente a TO-BE |
| Reducción administrativa | % | Diferencia relativa de promedios |
| Tiempo recuperado | min | Diferencia absoluta de promedios |
| Calidad documental | 0–10 | Criterios cumplidos |
| Hojas evitadas | hojas/par | Diferencia entre métodos |
| Traslados evitados | traslados/par | Diferencia entre métodos |
| Atención y espera | min | Separar atención pedagógica y espera operativa |
| Esfuerzo percibido | 1–5 | Registro complementario exportable |

**Cálculo principal:** reducción (%) = 100 × (promedio AS-IS − promedio TO-BE) / promedio AS-IS.

Solo se comparan pares completos con el mismo código de participante, par, rol, contexto y orden. El sistema empieza sin resultados; no contiene tiempos de ejemplo.

### Lista de cotejo de calidad

| Nº | Criterio | Nº | Criterio |
| :---: | :--- | :---: | :--- |
| 1 | Fecha, hora y lugar | 6 | Acuerdos completos |
| 2 | Identificación de participantes y estudiante ficticio | 7 | Responsables correctos |
| 3 | Motivo de la reunión | 8 | Fechas acordadas |
| 4 | Hechos relevantes completos | 9 | Sin información inventada |
| 5 | Descripción objetiva y fiel | 10 | Acta lista para archivo |

## 06 · Protocolo de campo

1. Preparar dos casos ficticios equivalentes en duración, participantes, acuerdos y destinatarios.
2. Asignar códigos sin nombres ni datos personales; alternar el orden A/B entre participantes.
3. Ejecutar el método tradicional físico en la prueba A y ACTA PRO real en la B.
4. Registrar intervalos no superpuestos; excluir los días de espera entre solicitud y reunión. Separar trabajo activo, atención y espera operativa.
5. Marcar «No aplica» únicamente en etapas realmente ausentes. Si una etapa no pudo observarse, no cerrar el registro como completo.
6. Evaluar ambas actas con los mismos requisitos y registrar hojas, traslados y esfuerzo.
7. Guardar cada prueba y exportar respaldo. Comparar los pares completos.

<details>
<summary><strong>Caso simulado sugerido</strong></summary>

Estudiante ficticio E-01: seguimiento académico. Acuerdos: entregar pendientes el 4 de diciembre, supervisar diariamente la agenda, proporcionar material de refuerzo y realizar seguimiento el 11 de diciembre. Preparar otro caso equivalente con datos ficticios distintos y requisitos idénticos. Definir de antemano los hechos esperados.

</details>

## 07 · Arquitectura y publicación

```mermaid
%%{init: {"theme":"base","themeVariables":{"background":"transparent","primaryColor":"#F0FAF5","primaryTextColor":"#153D30","primaryBorderColor":"#288063","lineColor":"#288063","secondaryColor":"#E1F3E9","tertiaryColor":"#FFFFFF","edgeLabelBackground":"#F0FAF5"}}}%%
flowchart LR
 A["Observador<br/>Navegador"] --> B["HTML + CSS<br/>Interfaz"]
 B --> C["JavaScript<br/>Medición y análisis"]
 C --> D[("LocalStorage<br/>Resultados")]
 D --> E["Dashboard"]
 E --> F["CSV"]
 E --> G["JSON"]
 G -->|Importar respaldo| D
 classDef highlight fill:#DDF3E7,stroke:#287D60,color:#153D30,stroke-width:2px
 class C,E highlight
```

| Archivo | Responsabilidad |
| :--- | :--- |
| [index.html](index.html) | Interfaz y protocolo |
| [styles.css](styles.css) | Diseño adaptable |
| [app.js](app.js) | Cronómetros, almacenamiento, comparación y exportación |
| [README.md](README.md) | Documentación y metodología |

**Ejecución:** abrir index.html junto con los otros archivos en un navegador moderno, preferiblemente mediante un servidor HTTP estático. Para publicar, crear un sitio independiente y desplegar exclusivamente la carpeta validation-lab, por ejemplo mediante carga manual en Netlify Drop. No cambiar la configuración de producción del repositorio.

## 08 · Privacidad, límites y comprobación

- Usar casos ficticios y códigos anónimos. No almacenar nombres, audios, transcripciones ni información sensible.
- Obtener consentimiento para cualquier grabación; no publicar respaldos con datos personales.
- No hay servidor, autenticación, sincronización ni integración automática con ACTA PRO.
- El almacenamiento local no es una auditoría inmutable; exportar respaldos tras cada sesión. Una medición activa se pierde al recargar o cerrar.
- Una muestra pequeña ofrece evidencia preliminar, no conclusiones generalizables.

| Comprobación previa al piloto | Estado |
| :--- | :--- |
| Archivos de aplicación y documentación en la rama | Disponibles |
| Cambio entre cronómetros y bloqueo de etapas pendientes | Pendiente de prueba en navegador |
| Guardado, persistencia y cálculo con pares completos | Pendiente de prueba en navegador |
| Exportación, importación y deduplicación | Pendiente de prueba en navegador |
| Visualización móvil y escritorio | Pendiente de prueba en navegador |
| Publicación independiente y validación con docentes | Pendiente |

---

<p align="center"><strong>ACTA PRO · Evidencia antes que promesas</strong></p>
