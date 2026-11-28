# Uso de inteligencia artificial en ACTA PRO

Este documento declara **cómo se usó asistencia de IA** para construir ACTA PRO:
en qué, con qué alcance, qué hizo cada parte y qué salió mal.

Se publica por iniciativa propia. Todo lo que afirma se puede comprobar contra
el historial de Git con las órdenes de la sección 7. **No hay nada aquí que
dependa de creernos.**

Fecha de esta declaración: **28 de noviembre de 2026**.

---

## 1. Los números, primero

| | |
| --- | --- |
| Commits totales | **116** |
| Commits con co-autoría de IA declarada | **52** |
| Commits sin ella | **64** |
| Líneas añadidas en total | 53 699 |
| Líneas añadidas en los commits con co-autoría | 49 332 |
| Primer commit con co-autoría | `4cd36cb` · 17 ago 2026, 09:16 |
| Último | `3aafcb6` · 28 nov 2026, 11:05 |

El coautor declarado es uno y siempre el mismo:

```
Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
```

**La marca nunca se ha retirado de ningún commit.** Está en el historial
publicado y cualquiera la ve sin pedir permiso a nadie.

Dicho sin rodeos: **la mayor parte del volumen de código de este repositorio se
escribió con asistencia de IA.** Decir lo contrario sería falso y, además,
trivial de desmentir con una sola orden de Git.

## 2. En qué se usó

| Área | Alcance de la asistencia |
| --- | --- |
| Código de la aplicación (Next.js, React, TypeScript) | Amplio |
| Esquema de base de datos y migraciones de PostgreSQL | Amplio |
| Políticas de seguridad: RLS, privilegios, disparadores | Amplio |
| Pruebas: unitarias, de integración, SQL y de navegador | Amplio |
| Documentación técnica | Amplio |
| Integración con PLAUD, Deepgram y Anthropic | Amplio |
| Diagnóstico de fallos y depuración | Amplio |
| Identidad visual, logotipo y diagramas | Del equipo humano |
| Decisiones de producto y alcance | Del equipo humano |
| Credenciales, despliegue y cuentas de proveedor | Del equipo humano |

## 3. Qué hizo la persona y qué no delegó

Esto importa más que el reparto de líneas:

- **Las decisiones de producto.** Qué construir, para quién, con qué límites y
  en qué orden. Cada fase empezó con un encargo escrito por una persona.
- **Las credenciales.** Ninguna clave de proveedor se obtuvo, registró ni
  contrató por la IA. Las cuentas de Supabase, Deepgram, Anthropic, Netlify y
  PLAUD son del equipo humano.
- **La autorización del gasto.** Las pruebas que consumen crédito están detrás
  de una verja explícita (`scripts/allow-paid-tests.mjs`), y se ejecutan solo
  cuando una persona lo autoriza.
- **La revisión y la aceptación.** Cada cambio se revisó antes de publicarse, y
  varias propuestas de la IA se rechazaron o se rehicieron.
- **El hardware y las pruebas físicas.** La grabación real con el dispositivo
  PLAUD NotePin la hizo una persona, con su aparato y su cuenta.

## 4. Las reglas que se impusieron a la asistencia

No son adornos: están aplicadas en el código y hay pruebas que las sostienen.

**No inventar capacidades.** Donde la documentación de un proveedor no dice
algo, el repositorio dice **que no lo dice**. El adaptador de PLAUD declara su
suposición sobre la forma de la respuesta y **falla ruidosamente** si no encaja,
en lugar de producir un acta con los tiempos corridos
(`src/lib/plaud/segments.ts`).

**No simular hardware.** La pantalla de PLAUD no tiene modo demostración ni un
dispositivo de ejemplo. Mientras no haya un aparato autorizado, los controles de
grabación física están deshabilitados y dicen qué falta. El panel afirma
literalmente «No es audio Bluetooth en vivo».

**Rotular lo simulado.** Hay dos proveedores simulados —para el acta y para la
transcripción— y los dos se identifican en la respuesta, en el evento, en la
auditoría y en la columna `provider` de la base. Una fila que no dijera de dónde
salió su transcripción se leería, meses después, como si hubiera salido de una
reunión.

**No dejar que un atajo de pruebas funcione en producción.** La guarda no mira
`NODE_ENV` —que vale `production` también en el servidor de pruebas— sino **a
qué base de datos apunta la aplicación** (`src/lib/testing/guards.ts`). Si la
variable se colara en el despliegue, la guarda seguiría negándose.

**La autoridad está en Postgres, no en la interfaz.** Las reglas que importan
—máquina de estados, aislamiento entre instituciones, inmutabilidad de la
auditoría— viven en disparadores y privilegios de la base. Una pantalla que
oculte un botón no es una regla; un `REVOKE` sí.

## 5. Qué salió mal

Un documento sobre uso de IA que solo cuente aciertos no sirve. Estos fallos
los cometió la asistencia y están corregidos en el historial:

| Fallo | Cómo se detectó |
| --- | --- |
| El adaptador de PLAUD construía mal la URL: una ruta con barra inicial descartaba el camino de la base y **todas** las llamadas habrían dado 404 | Un diagnóstico escrito para otra cosa. Comprobado contra el host real: la URL mala responde 404 y la buena, 401 |
| El barrido de capturas habría cerrado **grabaciones en curso** de más de 90 minutos, con la reunión en marcha | Revisión pedida expresamente en un encargo |
| `finish_generation` fijaba `generator='anthropic'` a fuego: un borrador que no vio ningún modelo quedaba registrado como escrito por uno | Al añadir el proveedor simulado |
| Una solicitud de transcripción podía **cobrarse dos veces** si el proveedor aceptaba el trabajo y se perdía la respuesta | Auditoría del procesamiento asíncrono |
| Un recuento mal escrito en un informe: «once operaciones HTTP» cuando son trece | Comprobación posterior, ahora automatizada |
| Un índice único parcial mal diseñado que no protegía nada, porque excluía el estado inicial | Dos pruebas que fallaron |
| **Se vació una base de datos local** con un `supabase db reset`, perdiendo datos de prueba | Al revisar el entorno después |

El último merece una nota: fue una operación destructiva que una persona no
había pedido. Los datos del piloto real estaban en otra pila y no se perdieron,
pero el margen fue casualidad y no diseño. De ahí viene la regla, ahora
escrita en `docs/PRUEBAS.md` §8, de no aplicar migraciones a mano.

Tres de esos siete fallos los encontró el propio trabajo de revisión que un
encargo humano pidió expresamente. Ninguno lo encontró un usuario.

## 6. Lo que la IA no tuvo ni hizo

- **No tuvo cuentas propias.** Ningún registro, ninguna suscripción, ninguna
  compra. No se contrató ningún servicio.
- **No desplegó a producción por su cuenta**, ni aplicó migraciones remotas sin
  autorización expresa y por escrito.
- **No fusionó nada a `main`.** El trabajo vive en `integracion/plaud` con su
  Pull Request abierto para revisión humana.
- **No usó datos de estudiantes reales.** Todo lo que hay en las pruebas es
  ficticio y se retira al terminar.
- **No hizo ingeniería inversa** del Bluetooth de PLAUD ni usó endpoints
  privados, aunque eso habría desbloqueado antes la integración.

## 7. Cómo comprobarlo usted mismo

Cuántos commits declaran co-autoría de IA:

```powershell
git log --grep="Co-Authored-By: Claude" -i --oneline | Measure-Object -Line
```

Cuáles son, con su fecha:

```powershell
git log --grep="Co-Authored-By: Claude" -i --pretty=format:"%h | %ad | %s" --date=format:"%Y-%m-%d %H:%M"
```

Cuántos **no** la declaran:

```powershell
git log --invert-grep --grep="Co-Authored-By: Claude" -i --oneline | Measure-Object -Line
```

El mensaje completo de un commit, con su pie de co-autoría:

```powershell
git show --no-patch --format=full 3aafcb6
```

## 8. Postura

ACTA PRO se construyó con asistencia de IA y **no se presenta de otra manera**.
La co-autoría está en el historial desde el primer commit, no se ha retirado de
ninguno, y este documento existe para que nadie tenga que descubrirla por su
cuenta.

Lo que el equipo humano reclama como propio es lo que de verdad le corresponde:
decidir qué construir, exigir que nada se afirmara sin comprobarlo, rechazar lo
que no cumplía, poner el hardware y la cuenta para la prueba real, y responder
por el resultado.

Si quien evalúe este trabajo necesita conocer el reparto exacto, está en las
órdenes de la sección 7. Si necesita conocer los límites de lo construido, están
declarados en `README.md` y en `docs/`, incluido lo que **no** funciona.

Véase también [`PRIOR_WORK.md`](PRIOR_WORK.md), que declara qué parte del
proyecto existía antes de las 17:00 del 27 de noviembre de 2026.
