# Declaración de trabajo previo

Este documento declara, con fechas y horas verificables, **qué parte de ACTA
PRO existía antes de las 17:00 del 27 de noviembre de 2026** y qué se ha tocado
después.

Se publica por iniciativa propia. Todo lo que afirma se puede comprobar contra
el historial de Git con los comandos de la sección 7; no hay nada aquí que
dependa de creernos.

**Actualizado el 28 de noviembre de 2026.** La primera versión de este documento
se escribió la noche del 27 y decía que después del corte solo había tres
commits de documentación. Eso era cierto entonces y **ya no lo es**: desde
entonces el proyecto ha seguido avanzando. Dejar aquí la cifra vieja habría
parecido ocultación, y la cifra vieja es trivial de desmentir con una orden de
Git, así que se corrige.

Sobre el uso de asistencia de inteligencia artificial hay un documento aparte y
más detallado: [`AI_USAGE.md`](AI_USAGE.md).

---

## 1. Resumen

| | |
| --- | --- |
| Inicio del proyecto | **17 de agosto de 2026**, 09:16 |
| Commits totales | **116** |
| Commits **anteriores** a las 17:00 del 27-nov-2026 | **32** |
| Commits **posteriores** a las 17:00 | **84** |
| Volumen anterior al corte | 41 864 líneas añadidas · 2 289 eliminadas |
| Volumen posterior al corte | 11 835 líneas añadidas · 1 484 eliminadas |
| Volumen acumulado | 53 699 añadidas · 3 773 eliminadas · 310 archivos |

Lo que sigue siendo cierto, y es la afirmación que este documento existe para
sostener:

> **Todo el núcleo de ACTA PRO —el recorrido completo de la reunión al acta
> firmada, el esquema de base de datos, las políticas de seguridad y el banco de
> pruebas— es anterior a las 17:00 del 27 de noviembre.** Son las 41 864 líneas
> de la fila correspondiente, el 78 % del volumen añadido.

Lo posterior al corte **no es solo documentación**, y conviene decirlo con
claridad: son 84 commits que añaden la integración con el dispositivo PLAUD, el
esqueleto de la aplicación intermediaria, la separación de niveles de prueba y
varias correcciones. El detalle está en la sección 5.

---

## 2. La línea de las 17:00

| | Commits | Qué tocaron |
| --- | --- | --- |
| Antes de las 17:00 | **32** | Aplicación, base de datos, pruebas, documentación técnica, despliegue |
| Después de las 17:00 | **84** | Integración con PLAUD, niveles de prueba, correcciones y documentación |

Las tres primeras horas tras el corte sí fueron solo documentación, y son las
que la primera versión de este documento enumeraba:

| Hora | Commit | Qué hizo | Archivos |
| --- | --- | --- | --- |
| 19:56 | `4f53b95` | README de presentación con esta misma declaración | `README.md` |
| 20:12 | `a1d02fd` | Completa el README con las secciones del repositorio original y añade tres flujogramas | `README.md`, 3 × `docs/img/*.svg` |
| 20:51 | `b7c0f24` | Corrige el recuento de comprobaciones: decía 386 y la tabla suma 420 | `README.md` |

Ninguno de los tres toca `src/`, `supabase/`, `tests/`, `scripts/` ni la
configuración de despliegue. **A partir de las 23:00 de esa misma noche, sí.**

---

## 3. Qué existía antes de hoy

El proyecto lleva tres meses en marcha. Por fases:

| Fecha | Commits | Qué se construyó |
| --- | --- | --- |
| 17 ago 2026 | 2 | MVP completo: de la reunión al acta, identidad visual y seguimiento de acuerdos |
| 13 nov 2026 | 2 | Preparación del despliegue y resiliencia cuando una integración falla |
| 24 nov 2026 | 2 | Cierre de una vulnerabilidad crítica de ejecución remota y aislamiento del E2E respecto de las credenciales reales |
| 25 nov 2026 | 12 | Endurecimiento de seguridad: firma atómica, retirada de `TRUNCATE`, auditoría infalsificable, idempotencia documental, pruebas de concurrencia |
| 26 nov 2026 | 7 | Nueve migraciones aplicadas al proyecto remoto, publicación en Netlify y dos regresiones corregidas |

**Subtotal anterior a hoy: 25 commits.**

---

## 4. Qué se hizo hoy, antes de las 17:00

Siete commits, entre las 06:25 y las 14:06:

| Hora | Commit | Qué hizo |
| --- | --- | --- |
| 06:25 | `703e1be` | Aislamiento entre dos instituciones comprobado por la API (16 casos), política de lectura corregible e integración continua con GitHub Actions |
| 06:36 | `63a45f8` | Cada firma queda atada a la sesión que la capturó y declara cómo se verificó |
| 12:01 | `fd7e148` | Generación de actas en segundo plano con cola persistente, y verificación de firmas por versión |
| 12:04 | `907a728` | Aísla los proveedores externos durante las pruebas de construcción |
| 12:09 | `b9bab7e` | Separa la activación de la firma verificada del despliegue del esquema |
| 12:57 | `f8d94a9` | Pruebas de la activación de la firma verificada y de los límites del código de un solo uso |
| 14:06 | `e062743` | Prepara la transición y cierra la vía insegura en el procedimiento de recuperación |

**Subtotal de hoy antes de las 17:00: 7 commits.** El último quedó registrado
**dos horas y cincuenta y cuatro minutos antes** del corte.

---

## 5. Qué se hizo después de las 17:00

Ochenta y cuatro commits, repartidos así por volumen de archivos tocados:
`src/` (94), `docs/` (34), `tests/` (28), la raíz (27), `scripts/` (14),
`connect/` (11), `supabase/` (5), `.github/` (2) y `netlify/` (1).

Por temas, y sin omitir nada relevante:

| Tema | Qué se añadió |
| --- | --- |
| **Investigación de PLAUD** | Capacidades reales del dispositivo y de su API, precios confirmados, licencia del SDK y los bloqueos, todo con su fuente oficial |
| **Infraestructura de captura** | Máquina de estados de ocho estados con guardas en PostgreSQL, tablas `capture_sessions` y `capture_events`, contratos de siete eventos |
| **Trece operaciones HTTP** | El contrato entre ACTA PRO y su aplicación intermediaria, con idempotencia, aislamiento institucional y latido |
| **Interfaz de captura** | Selector de tres fuentes —micrófono, PLAUD, archivo— que dice qué falta cuando una no está disponible |
| **ACTA PRO Connect** | Esqueleto en Swift, **compilado y probado en macOS** mediante GitHub Actions: 26 pruebas, 0 fallos |
| **Niveles de prueba** | Cuatro niveles separados y una verja que impide gastar crédito de proveedores sin autorización expresa |
| **Proveedores simulados** | Para el acta y para la transcripción, rotulados en la respuesta, el evento, la auditoría y la base |
| **Piloto real con el NotePin** | Puente local con la cuenta oficial de PLAUD, importación a almacenamiento privado y transcripción con Deepgram |
| **Correcciones** | Siete fallos reales, entre ellos un posible cobro doble y un barrido que habría cerrado grabaciones en curso |

Cuatro migraciones nuevas de base de datos, **aplicadas solo en local**. Nada de
esto se ha fusionado a `main`: vive en `integracion/plaud` con su Pull Request
abierto para revisión.

El banco de pruebas pasó de 420 a **más de 600 comprobaciones**, y ninguna
consume crédito de ningún proveedor externo.

---

## 6. Asistencia de inteligencia artificial

El historial registra co-autoría con un asistente de IA (`Co-Authored-By:
Claude Opus 5`) en **52 de los 116 commits**. No se ha retirado esa marca de
ninguno, y es visible para cualquiera que lea el historial.

Se declara aquí porque está en el repositorio: omitirlo en este documento y
dejarlo en los commits sería la peor combinación posible.

El alcance exacto —en qué se usó, qué decidió una persona, qué reglas se le
impusieron y **qué salió mal**— está en [`AI_USAGE.md`](AI_USAGE.md).

---

## 7. Cómo comprobarlo usted mismo

Historial completo con fecha y hora:

```powershell
git log --pretty=format:'%h | %ad | %s' --date=format:'%Y-%m-%d %H:%M'
```

Contar a cada lado de la línea:

```powershell
git rev-list --count --before='2026-11-27 17:00' HEAD
```

```powershell
git rev-list --count --after='2026-11-27 17:00' HEAD
```

Ver exactamente qué archivos tocó lo posterior al corte:

```powershell
git log --after='2026-11-27 17:00' --name-only --pretty=format:'%h %ad %s' --date=format:'%H:%M'
```

Cuánto volumen hay a cada lado de la línea:

```powershell
git log --before='2026-11-27 17:00' --pretty=tformat: --numstat
```

Cuántos commits declaran co-autoría de IA:

```powershell
git log --grep="Co-Authored-By: Claude" -i --oneline | Measure-Object -Line
```

---

## 8. Lo que **no** se ha hecho

Conviene decirlo explícitamente, porque son las maniobras que invalidarían
cualquier declaración:

- **No se han alterado fechas de commits.** Las marcas de tiempo son las
  originales de autoría.
- **No se ha reescrito el historial** para esconder, fusionar ni dividir
  commits. No se ha usado `rebase`, `amend` ni `filter-branch` sobre el trabajo
  ya publicado.
- **No se ha borrado ninguna rama ni commit** para ocultar actividad.
- **No se ha retirado la marca de co-autoría** de ningún commit.

Hubo un único `push --force`, y fue sobre el commit inicial automático que
GitHub crea al abrir un repositorio vacío, para sustituirlo por el historial
real. No eliminó trabajo de nadie.

---

## 9. Sobre la aceptación del proyecto

Este documento **no declara que el proyecto cumpla ninguna base ni reglamento
concreto**, porque quienes lo escribimos no los tenemos delante.

Lo que hace es poner los hechos completos y verificables a disposición de quien
evalúe, que es lo único que un documento como este puede hacer con honestidad.
Si las bases exigen que el trabajo comience después de una hora determinada,
eso es una cuestión de admisibilidad que corresponde resolver con la
organización, no con la redacción de este archivo.

La recomendación, sencilla: leer la regla concreta y, si hay duda, preguntarla
antes de la entrega. Una declaración clara leída por un evaluador es siempre
mejor situación que un historial que alguien descubre por su cuenta.
