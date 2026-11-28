# Compilar ACTA PRO Connect sin Mac y sin Xcode

> **Investigación, no implementación.** Nada de lo que hay aquí contrata un
> servicio ni desarrolla una segunda aplicación. Lo que se buscaba era saber qué
> se puede compilar hoy, desde Windows, y con qué evidencia.

Consultado el **2026-11-28**.

---

## 1. La pregunta y la respuesta corta

El entorno de desarrollo es Windows. Xcode no existe aquí, de modo que hasta
ahora de `connect/` solo se podía decir «se escribió contra la documentación y
se revisó a mano». Eso no es evidencia.

**Sí se puede obtener evidencia real de compilación, y es gratis.** GitHub
Actions ofrece corredores de macOS estándar sin coste en repositorios públicos,
y este repositorio es público.

| | Estado |
| --- | --- |
| Compilar Swift en macOS con GitHub Actions | **Preparado**, pendiente de su primera ejecución |
| Coste | **Cero** en repositorio público con corredor estándar |
| Lo que compila | El contrato: estados, cliente HTTP, protocolo del dispositivo |
| Lo que **no** compila | Cualquier cosa que toque el SDK de PLAUD |

## 2. Lo que se ha preparado

Dos archivos:

- **`connect/ios/Package.swift`** — un paquete mínimo que aísla en una
  biblioteca lo que no depende del SDK. No es la aplicación; es la parte
  verificable.
- **`.github/workflows/connect-ios.yml`** — ejecuta `swift build` en
  `macos-latest`, imprime la versión de Swift usada —para que la evidencia diga
  *con qué* compiló, no solo que compiló— y **falla a propósito** si alguien
  añade código que importe el SDK.

Esa última comprobación merece explicación: es una guarda contra el error que
más probablemente cometeríamos, que es escribir `PlaudDeviceBridge` a ciegas
contra una API que nadie puede leer. Si aparece, el flujo lo dice en lugar de
dejar pasar un archivo que habría que rehacer entero cuando llegue el SDK.

**Mientras no se ejecute, no se puede afirmar que compila.** Está dispuesto con
`workflow_dispatch` para poder lanzarlo a mano la primera vez.

## 3. El coste, con su letra pequeña

La documentación de facturación de GitHub indica que los corredores estándar
alojados por GitHub no cuestan nada en repositorios públicos, y eso incluye los
de macOS. **Los corredores grandes son la excepción y sí se facturan**, también
en repositorios públicos, así que el flujo usa `macos-latest` estándar a
propósito y eso no se cambia sin mirar la factura.

Hay un detalle que **no se pudo determinar**: varias fuentes de terceros
describen multiplicadores de minutos para macOS en repositorios privados
—10× según una, y según otra GitHub ya no publica multiplicadores— y no se pudo
confirmar cuál es la vigente. No afecta a este caso, porque el repositorio es
público, pero conviene saberlo si algún día se hiciera privado.

## 4. El SDK de PLAUD: qué se puede descargar y qué no

Esto resultó más matizado de lo que decía mi informe anterior.

El repositorio público es **`Plaud-AI/plaud-sdk-public`**, y su estructura
declarada es:

```
android/   ios/   sdk/   LICENSE   README.md
   └── sdk/android/   sdk/ios/
```

Su README describe los binarios: `PlaudBleSDK.framework`,
`PlaudDeviceBasicSDK.framework`, `PlaudWiFiSDK.framework` y
`plaud-sdk.aar`. **No se pudo confirmar que esos archivos estén realmente
comprometidos en el repositorio**: el listado de `sdk/` muestra las dos carpetas
`android/` e `ios/`, sin bajar un nivel más. Es una diferencia que importa, y
por eso se dice así en lugar de darla por hecha.

Sobre la licencia, sí hay respuesta clara:

- El `LICENSE` del repositorio es **Apache 2.0**, con copyright de Plaud Inc.
- **Ese archivo excluye expresamente los binarios**: dice que los del directorio
  `sdk/` son propietarios y se distribuyen bajo una licencia aparte.
- **El texto de esa licencia aparte no se encontró.** Las condiciones de
  redistribución de los binarios siguen **sin determinar**, y eso es relevante
  si algún día ACTA PRO Connect se publicara en una tienda.

Requisitos de plataforma que el README sí declara: **iOS 14.0+** con Swift 5.0,
solo arm64 y **solo dispositivo físico** —sin simulador—; **Android 5.0+**
(minSdk 21), arm64-v8a y armeabi-v7a, **solo dispositivo físico** —sin
emulador—.

## 5. Android con Kotlin desde Windows

**Técnicamente es el camino con menos fricción desde este equipo**, y conviene
decirlo aunque la recomendación siga siendo empezar por iOS:

- Android Studio y el SDK de Android funcionan en Windows sin más.
- No hace falta Mac para nada.
- El artefacto del SDK es un `.aar`, que se añade como dependencia local.
- Un `.aar` **no se puede compilar ni enlazar sin tenerlo**, así que todo
  depende de si está descargable o exige acuerdo de socio. Ver el punto 4.
- La prueba exige **dispositivo físico**: el emulador no sirve, porque no tiene
  el Bluetooth del aparato.

Dicho de otro modo: si el `.aar` resulta descargable, Android se puede empezar
desde aquí **hoy**; iOS necesitaría además un Mac o depender del corredor de
GitHub para cada compilación, que sirve para verificar pero es incómodo para
desarrollar.

Eso **no invierte la recomendación** de `ACTA_PRO_CONNECT.md`, que sigue siendo
empezar por la plantilla nativa; lo que cambia es cuál de las dos plataformas
conviene primero, y la respuesta honesta ahora es: **depende de si el `.aar` es
descargable**, y eso se sabrá al preguntar a PLAUD.

## 6. El contrato HTTP se reutiliza en las dos plataformas

Esto ya está resuelto por diseño, y es la parte que no habrá que rehacer.

`DeviceBridge` es la frontera. Todo lo que está por encima —los ocho estados, el
cliente de los endpoints de ACTA PRO, los reintentos, la idempotencia— **no sabe
que PLAUD existe**. Son unas trescientas líneas de Swift que se traducen a
Kotlin casi literalmente, porque solo hablan HTTP y JSON.

Y hay una prueba que lo sostiene: `tests/unit/connect-contract.test.ts` lee los
archivos Swift de verdad y comprueba que los ocho estados y las doce operaciones
coinciden con el servidor. Cuando exista la versión de Kotlin, la misma prueba
se extiende a ella y las tres copias quedan atadas.

## 7. Lo que sigue bloqueado, y por quién

| Bloqueo | De quién depende | Nuevo en este sprint |
| --- | --- | --- |
| ¿El prefijo `880` es un Plaud Note o un NotePin? | PLAUD Developer | La pregunta se concretó |
| Credenciales de socio | PLAUD Developer | No |
| ¿Son descargables los binarios del SDK? | Comprobación pendiente | **Sí** |
| Licencia de redistribución de los binarios | PLAUD Developer | **Sí**, sigue sin determinar |
| Dispositivo físico para probar BLE | Ya se tiene, si es compatible | No |
| Evidencia de compilación del Swift | Primera ejecución del flujo | **Preparado** |

**Lo que ya no está bloqueado:** compilar el Swift. Era un bloqueo de entorno y
se resuelve sin comprar nada.
