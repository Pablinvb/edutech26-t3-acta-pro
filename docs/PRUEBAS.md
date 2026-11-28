# Los niveles de prueba, y cuáles cuestan dinero

> **Resumen en una línea:** `npm run test:free` lo ejecuta todo sin gastar un
> céntimo. `npm run test:paid` requiere autorización expresa.

---

## 1. Los cuatro niveles

| Orden | Qué prueba | Qué necesita | Coste |
| --- | --- | --- | --- |
| `npm run test` | Lógica pura: 211 pruebas unitarias | Nada | **Cero** |
| `npm run test:integration` | Postgres, almacenamiento y las rutas reales: 84 pruebas | Docker con la pila local | **Cero** |
| `npm run test:e2e` | La interfaz, con repositorio en memoria | Navegador | **Cero** |
| `npm run test:e2e:local` | **El recorrido completo**, de la reunión al PDF | Docker + navegador | **Cero** |
| `npm run test:security` | 203 comprobaciones SQL de privilegios, RLS y guardas | Docker | **Cero** |
| `npm run test:paid` | Los proveedores externos **de verdad** | Credenciales | **Consume crédito** |

Las primeras cinco son `npm run test:free`.

## 2. Por qué el nivel gratuito es el de omisión

Hasta este sprint, `test:e2e:local` **gastaba un crédito de Anthropic cada vez
que se ejecutaba**, y nada lo advertía: se llamaba como una prueba local
cualquiera.

El problema de eso no es el importe. Es que una prueba que cuesta se ejecuta
poco, y una prueba que se ejecuta poco deja de ser una red. De hecho esa prueba
llevaba días en rojo por dos fallos distintos y nadie lo había visto, porque
nadie la ejecutaba.

Ahora el recorrido completo tarda **18 segundos y no cuesta nada**, así que se
puede ejecutar en cada cambio.

## 3. Cómo se ejecuta lo que sí cuesta

```powershell
$env:ACTA_ALLOW_PAID_TESTS="1"; npm run test:paid
```

Sin esa variable, `scripts/allow-paid-tests.mjs` se niega y explica por qué. El
portero existe porque la decisión de gastar tiene que ser explícita, no un
efecto secundario de escribir `npm test`.

Qué cubre ese nivel y los otros no:

- **`test:smoke`** comprueba que cada credencial configurada funciona contra su
  servicio. Omite el bloque de cada proveedor que no esté configurado: sin clave
  no hay nada que comprobar.
- **`test:e2e:local:real`** ejecuta el mismo recorrido completo con Anthropic de
  verdad. Lo que añade es la integración con el servicio: que el modelo
  responda, que su salida cumpla el esquema y que quepa en el plazo.

## 4. Los proveedores simulados

Hay dos, y los dos respetan el contrato del real.

| Simulado | Sustituye a | Se identifica como |
| --- | --- | --- |
| `src/lib/anthropic/simulated.ts` | La redacción del acta | `generator: "demo"`, `model: "simulado-v1"` |
| El proveedor `simulado` de `src/lib/capture/flow.ts` | La transcripción | `provider: "simulado"` en la sesión y en la auditoría |

**Respetar el contrato significa pasar por la misma validación.** El proveedor
simulado de actas atraviesa `normalizeMinutes`, `MinutesSchema` y la
comprobación de segmentos huérfanos, igual que la salida del modelo. Si pasara
por un camino más permisivo, el recorrido no verificaría el que corre en
producción.

**No analizan nada, y lo dicen.** El borrador simulado cita las intervenciones
textualmente, agrupa los temas por posición y busca acuerdos por palabras
clave. `language_flags` queda vacío a propósito: detectar lenguaje subjetivo sí
exige interpretar, y fingirlo sería lo peor de todo, porque alguien leería el
borrador como el trabajo de un modelo.

### Por qué no se pueden activar en producción

La guarda **no usa `NODE_ENV`**, y conviene saber por qué: el recorrido de
pruebas corre con `next build && next start`, y `next start` pone
`NODE_ENV=production` igual que el despliegue. Una guarda basada en eso cerraría
la puerta justo donde hace falta abrirla.

Lo que autoriza un atajo es **a qué base de datos apunta la aplicación**: o
Supabase es de esta máquina, o se está en modo demostración, que usa un
repositorio en memoria. Las dos son comprobables en el momento, no declaradas.

Eso es deliberadamente más fuerte que una bandera. Si `ACTA_MINUTES_PROVIDER` se
colara en el despliegue —que es la forma realista de que esto falle—, la guarda
seguiría negándose, porque la base de producción no es local.

Y pedir el simulado donde no se puede **lanza**; no se degrada al proveedor
real. Degradarse sería lo cómodo y lo peligroso: una prueba que cree estar
simulando y esté gastando crédito contra datos de verdad.

## 5. El ejecutor local del trabajo en segundo plano

El navegador despacha la generación contra
`/.netlify/functions/minutes-background`, y esa ruta **solo la sirve Netlify**.
Con `next start` devuelve 404, el despacho nunca recibe su 202 y el trabajo se
queda en cola para siempre.

Se evaluaron los dos caminos:

| | Netlify Dev | Ejecutor local |
| --- | --- | --- |
| Fidelidad al despliegue | Mayor: sirve las funciones de verdad | Alta: el **mismo** manejador, invocado directamente |
| Dependencias | `netlify-cli`, cientos de megas | Ninguna |
| En integración continua | Hace falta el CLI | Funciona tal cual |
| Riesgo | Un cambio del CLI pone la prueba en rojo por motivos ajenos | Ninguno nuevo |
| Lo que no cubre | — | El salto HTTP a Netlify |

Se eligió el segundo, y la clave es que **no reimplementa nada**:
`src/app/api/dev/minutes-background/route.ts` importa el mismo manejador por
omisión que despliega Netlify. La reserva del trabajo, la huella, los
reintentos, `claim_generation`, `finish_generation` y la máquina de estados son
los mismos objetos de código.

Tres cierres, y hacen falta los tres: `ACTA_LOCAL_JOB_RUNNER` activada, un
entorno sin datos reales, y el mismo `X-Acta-Job` que exige la función de
Netlify —que lo comprueba el propio manejador, de modo que no se puede saltar
por esta ruta—.

## 6. Lo que las pruebas siembran en lugar de hacer

Dos cosas, y las dos están dichas en el propio archivo donde ocurren:

- **La transcripción**, en el recorrido completo. El navegador no puede hablar
  por un micrófono.
- **El código de verificación de firma.** Se entrega por correo a través de
  Resend, que no tiene equivalente local. Se siembra el reto con la **misma**
  fórmula de HMAC y sal que `issueCode`, de modo que lo que viene después —la
  reautenticación con la contraseña, `verify_signing_code`, el contador de
  intentos— es real. Se salta solo la entrega del correo.

El criterio es el mismo en los dos casos: lo que el navegador no puede hacer se
siembra, y se dice que se sembró.

## 7. Las pruebas que se escribieron para no pasar por el motivo equivocado

Merece la pena conocerlas, porque son las que han encontrado fallos reales:

- **La transición imposible se intenta con el rol de servicio**, saltándose la
  aplicación, porque lo que se mide es el disparador de Postgres. Si solo lo
  impidiera la aplicación, un cliente que llamara a la API lo conseguiría.
- **El aislamiento del barrido se comprueba en las dos direcciones**: que un
  centro no cierra las capturas de otro, y que el barrido del centro propietario
  sí las cierra. Sin la segunda, la primera pasaría por no haber nada que
  cerrar.
- **El recorrido completo afirma según el nivel**: si el modo gratuito registrara
  `anthropic` significaría que gastó crédito, y si el pagado registrara `demo`
  significaría que no probó lo que quería probar.
- **La prueba del contrato de Connect** se verificó en negativo: al retirar una
  ruta del servidor, falla.
- **La prueba de sincronía de la documentación** también: al documentar una ruta
  inexistente, falla.

---

## 8. Si las pruebas de integración fallan, mire primero si la base ha derivado

Esto costó una diagnosis entera, así que queda escrito.

Las migraciones nuevas se pueden aplicar a mano con `psql` mientras se
escriben, y es cómodo. El problema llega cuando el archivo se sigue editando
después: la base de desarrollo se queda con la versión que se aplicó, el
archivo tiene otra, y **nada avisa**. Las pruebas empiezan a fallar por objetos
que faltan —un índice, una guarda de un disparador— y el síntoma no se parece a
la causa.

En un caso real de este proyecto, cuatro pruebas del barrido de capturas
fallaron porque a la base le faltaba un índice único añadido al archivo de
migración después de aplicarlo. El código estaba bien: ejecutado a mano contra
una fila sembrada, el barrido funcionaba. Lo que no estaba bien era la base.

**La comprobación es una orden:**

```powershell
npx supabase db reset
```

Rehace la base local desde el historial completo de migraciones. Si las pruebas
pasan después, el problema era la deriva. Tarda un par de minutos y borra los
datos locales, que son de prueba.

Y una regla que se deduce de ahí: **una migración se da por aplicada cuando se
aplica desde el historial**, no cuando se ejecutó su SQL alguna vez.
`npm run verify:clean-install` lo comprueba sobre una pila desechable, sin tocar
la de desarrollo.
