# ACTA PRO Connect

Aplicación nativa intermediaria entre un dispositivo PLAUD y ACTA PRO.

> **Esto no compila todavía, y conviene saber por qué antes de leer el código.**
> Lo que hay son las interfaces que sí se pueden verificar sin el SDK, sin
> credenciales y sin entorno de compilación. Lo que no se puede verificar está
> marcado como tal en cada archivo, no insinuado.

---

## 1. Qué bloquea la compilación, hoy

| # | Bloqueo | Quién lo levanta | Afecta a |
| --- | --- | --- | --- |
| 1 | **El prefijo de serie `880` no aparece en la tabla de modelos soportados** de PLAUD, que solo enumera `881` y `882` | PLAUD Developer | Todo. Si no está soportado, lo demás no sirve para *este* aparato |
| 2 | Los binarios del SDK (`PlaudBleSDK.framework`, `plaud-sdk.aar`) no se pueden descargar sin ser socio | PLAUD Developer | `PlaudDeviceBridge` |
| 3 | No hay credenciales (`PLAUD_CLIENT_ID`, `PLAUD_CLIENT_API_KEY`, token de usuario) | PLAUD Developer | La subida de audio a PLAUD |
| 4 | **No hay entorno de compilación de iOS**: este proyecto se desarrolla en Windows y Xcode no existe aquí | Hace falta un Mac | Compilar y firmar cualquier cosa |
| 5 | El SDK exige **dispositivo físico**: ni simulador ni emulador | Hace falta el aparato | Cualquier prueba de BLE |

El cuarto merece una nota: **nada del Swift de esta carpeta se ha compilado.**
No está «probado en iOS», no está «validado», y decir lo contrario sería
mentira. Se ha escrito contra la documentación pública y revisado a mano.

## 2. Lo que sí se puede verificar sin nada de lo anterior

Una cosa, y es la que más se rompe en la práctica: **el contrato con ACTA PRO**.
Los nombres de los estados, las rutas, los códigos de respuesta y la clave de
idempotencia no dependen del SDK ni del aparato. Si Swift y el servidor
discrepan ahí, la aplicación falla el primer día con el hardware delante,
que es el peor momento posible para descubrirlo.

Por eso hay una prueba, `tests/unit/connect-contract.test.ts`, que lee estos
archivos Swift y comprueba contra el servidor que:

- los ocho estados son los ocho mismos, escritos igual;
- las rutas que declara el cliente Swift existen como rutas de Next.

Es la misma idea que ya se aplica entre TypeScript y el disparador de Postgres:
la matriz está escrita dos veces a propósito, y la forma de descubrir que han
dejado de coincidir es que algo falle.

## 3. Por qué nativo y no React Native

Decidido en `docs/ACTA_PRO_CONNECT.md`, en resumen: el SDK son binarios nativos,
así que con React Native habría que escribir Swift y Kotlin **igualmente**, más
el puente. Para una aplicación cuyo único trabajo es conectividad, el puente es
coste puro.

El argumento en contra se mantiene por escrito: dos bases de código se
mantienen peor que una, y si Connect creciera hasta tener pantallas y lógica de
negocio, la balanza se invertiría.

## 4. La arquitectura, pensada para que Android entre después

```
   ios/ActaProConnect/                  android/   (todavía no existe)
   ├── CaptureState.swift   ─┐          
   ├── ActaProClient.swift   ├─ sin SDK, portable
   └── DeviceBridge.swift   ─┘  (protocolo)
            │
            └── PlaudDeviceBridge      ← la única pieza que toca el SDK
```

La regla de reparto es sencilla: **`DeviceBridge` es la frontera.** Todo lo que
está por encima —estados, contrato, reintentos, idempotencia— no sabe que PLAUD
existe y se traduce a Kotlin casi literalmente. Lo que está por debajo es lo
único específico de cada plataforma.

Se empieza por iOS por una razón concreta: es la prueba más corta de montar con
un solo aparato. No porque Android importe menos.

## 5. Lo que no se va a hacer

**No se va a hacer ingeniería inversa del Bluetooth del dispositivo**, ni
analizar su protocolo, ni hablar con él por vías no documentadas. Si el SDK
oficial no está disponible, la respuesta es esperar el SDK oficial, no rodearlo.

Tampoco se va a implementar `PlaudDeviceBridge` «a ciegas» contra una API que no
se puede leer. Un fichero lleno de llamadas inventadas a un SDK que nadie ha
visto parece progreso y no lo es: habría que reescribirlo entero el día que
llegue el de verdad, y mientras tanto da la impresión de que falta menos de lo
que falta.

## 6. Cuando lleguen el SDK y un Mac

En este orden:

1. Confirmar con PLAUD que el `880` está soportado. Si no, parar aquí.
2. Crear el proyecto de Xcode y añadir estos archivos tal cual.
3. Añadir `PlaudBleSDK.framework` e implementar `DeviceBridge` contra él.
4. Declarar en `Info.plist` los permisos de Bluetooth y de audio en segundo plano.
5. Ejecutar `tests/unit/connect-contract.test.ts` tras cada cambio de contrato.
6. Primera prueba con el aparato: emparejar, grabar un minuto, transferir,
   transcribir. Y **anotar lo que no coincida con lo documentado**, que es el
   verdadero resultado de esa prueba.
