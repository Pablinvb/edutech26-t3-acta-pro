# Declaración de trabajo previo

Este documento declara, con fechas y horas verificables, **qué parte de ACTA
PRO existía antes de las 17:00 del 27 de noviembre de 2026** y qué se ha tocado
después.

Se publica por iniciativa propia. Todo lo que afirma se puede comprobar contra
el historial de Git con los comandos de la sección 6; no hay nada aquí que
dependa de creernos.

---

## 1. Resumen

| | |
| --- | --- |
| Inicio del proyecto | **17 de agosto de 2026**, 09:16 |
| Commits totales | **35** |
| Commits **anteriores** a las 17:00 del 27-nov-2026 | **32** |
| Commits **posteriores** a las 17:00 | **3**, solo documentación |
| Volumen acumulado | 42 522 líneas añadidas · 2 456 eliminadas · 227 archivos |

**Todo el código de la aplicación, el esquema de base de datos y las pruebas
son anteriores a las 17:00.** Lo posterior es el README de presentación y tres
diagramas.

---

## 2. La línea de las 17:00

| | Commits | Qué tocaron |
| --- | --- | --- |
| Antes de las 17:00 | 32 | Aplicación, base de datos, pruebas, documentación técnica, despliegue |
| Después de las 17:00 | 3 | `README.md` y tres archivos `docs/img/*.svg` |

Los tres posteriores, sin omitir ninguno:

| Hora | Commit | Qué hizo | Archivos |
| --- | --- | --- | --- |
| 19:56 | `4f53b95` | README de presentación con esta misma declaración | `README.md` |
| 20:12 | `a1d02fd` | Completa el README con las secciones del repositorio original y añade tres flujogramas | `README.md`, 3 × `docs/img/*.svg` |
| 20:51 | `b7c0f24` | Corrige el recuento de comprobaciones: decía 386 y la tabla suma 420 | `README.md` |

Ninguno de los tres toca `src/`, `supabase/`, `tests/`, `scripts/` ni la
configuración de despliegue.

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

## 5. Asistencia de inteligencia artificial

El historial registra co-autoría con un asistente de IA (`Co-Authored-By:
Claude`) en los commits donde la hubo. No se ha retirado esa marca de ningún
commit, y es visible para cualquiera que lea el historial.

Se declara aquí porque está en el repositorio: omitirlo en este documento y
dejarlo en los commits sería la peor combinación posible.

---

## 6. Cómo comprobarlo usted mismo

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

---

## 7. Lo que **no** se ha hecho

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

## 8. Sobre la aceptación del proyecto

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
