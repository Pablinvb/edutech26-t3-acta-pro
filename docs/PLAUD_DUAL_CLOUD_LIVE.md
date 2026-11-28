# ACTA PRO — dos vías de PLAUD

## Cloud: NotePin original 880 (implementado como piloto local)

La grabación se realiza **en el NotePin**. Luego la aplicación oficial la sincroniza con Plaud Cloud; el CLI oficial de PLAUD en Windows consulta los archivos y obtiene una URL temporal. ACTA PRO importa esa grabación y utiliza su pipeline existente con Deepgram y PDF.

Esta vía no requiere PLAUD Embedded ni SDK Bluetooth, y no da transcripción en vivo.

### Iniciar el piloto

1. Instalar el CLI oficial: `npm install -g @plaud-ai/cli`, luego ejecutar `plaud login`.
2. Ejecutar ACTA PRO local (por defecto, `http://127.0.0.1:3188`) con Supabase **de pruebas**, las migraciones de captura y Deepgram configurados.
3. En la terminal del puente, exportar las variables que ya usa `scripts/plaud-cli-import.mjs`: `ACTA_PRO_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `ACTA_PRO_ACCESS_TOKEN` (o `ACTA_PRO_EMAIL` y `ACTA_PRO_PASSWORD`), `ACTA_PRO_PILOT_CONFIRMED=yes`. No publicar sus valores. `ACTA_PRO_URL` debe coincidir exactamente con el origen desde el que se abre ACTA PRO en el navegador.
4. Ejecutar `npm run plaud:cloud:bridge`. El proceso muestra una clave temporal y abre **solo** `127.0.0.1:3190`. No exponer ese puerto a Internet, proxy ni red local.
5. En ACTA PRO, abrir una reunión ficticia con consentimiento registrado, entrar en **Grabación → PLAUD → PLAUD Cloud**, escribir la clave, pulsar **Buscar grabaciones sincronizadas**, seleccionar la grabación y verificar su duración real en segundos.
6. Confirmar consentimiento y pulsar **Importar audio a esta reunión**. El importador **no** llama a Deepgram.
7. Tras importar, la pantalla ofrece **Transcribir con Deepgram**, con confirmación explícita de posible coste. El código de backend impide solicitar dos veces el mismo trabajo; si se pierde una respuesta, consultar el estado antes de reintentar.
8. Tras una transcripción legible, seguir con **Hablantes → Acta → Revisión → PDF**.

El puente es local, no requiere alojar credenciales PLAUD en Netlify y no guarda su clave en almacenamiento del navegador. El CLI administra la sesión OAuth local. Los errores del puente no entregan stdout, URL firmadas ni secretos al cliente. El panel nunca afirma que hay una conexión Bluetooth real.

**Limitación:** se debe abrir una terminal para mantener el puente local ejecutándose. La lista lee solo los 20 archivos más recientes; la selección también acepta un ID de archivo manual. No se han implementado sondeos periódicos ni asociación automática de grabaciones a reuniones, para evitar enlazar contenido privado a una reunión equivocada. El puente no está pensado todavía para distribución institucional ni para usuarios remotos.

Si un intento de importación falla a mitad, verificar la sesión en ACTA PRO **antes de repetir**. Si se inició una transcripción, **nunca** repetir una solicitud por un error de red sin reconciliación.

### Pruebas

```bash
npm run test:plaud:bridge
npm run test:plaud:cli
npm run typecheck
npm run lint
npm run build
```

La ejecución de estas pruebas no sustituye una validación funcional con la cuenta PLAUD autenticada y el Supabase local. La ruta E2E real todavía requiere prueba manual en el entorno del usuario.

## Live: Note Pro / NotePin S (interfaz técnica, no conectada)

PLAUD publicó `Plaud-AI/embedded-capacitor`, un ejemplo oficial para aplicaciones web empaquetadas como apps móviles con Capacitor, tanto iOS como Android.

Referencia: https://github.com/Plaud-AI/embedded-capacitor

El contrato de ACTA PRO está en `src/lib/plaud/live-bridge.ts`. El navegador devuelve `embeddedAvailable:false` y falla al intentar buscar o controlar un dispositivo; no crea conectividad falsa.

Para conectar hardware compatible se necesita:

- Crear el contenedor Capacitor separado del servidor Next.js, o utilizar una build web móvil apropiada; una app Next.js con rutas servidor no debe tratarse como HTML estático sin un backend disponible.
- Configurar los permisos y el plugin nativo siguiendo el repositorio oficial.
- Revisar las licencias de distribución y las credenciales de PLAUD Embedded antes de empaquetar binarios propietarios.
- Implementar las llamadas nativas reales de escaneo, conexión, grabación y transferencia usando el SDK oficial.
- Verificar con hardware compatible qué eventos PCM llegan y si constituyen **flujo continuo apto para Deepgram**. El PCM usado para visualización no demuestra por sí solo audio streaming real.
- Probar iOS o Android con un dispositivo físico; el emulador no sustituye una radio BLE real.

**El NotePin original 880 no es compatible con PLAUD Embedded**, según la documentación oficial: https://docs.plaud.ai/plaud-embedded/devices. No se intentará modificar el filtro de modelos ni emplear un protocolo BLE no documentado.

## Separación de responsabilidades

- `plaud-cloud-bridge.mjs`: sesión CLI del usuario, solo en el equipo local.
- `plaud-cloud-panel.tsx`: selección voluntaria de archivo y reunión, consentimiento, autorización separada del coste.
- `plaud-cli-import.mjs`: transferencia comprobable a ACTA PRO con `source:archivo`, no `source:plaud` para evitar fingir vínculo físico.
- `live-bridge.ts`: frontera para integración nativa futura con capacidades verificadas.
- API de captura: autenticación docente, aislamiento institucional, estado, reserva única de proveedor, persistencia y auditoría.

No incluye n8n. No se han aplicado migraciones en remoto ni fusionado `main`.
