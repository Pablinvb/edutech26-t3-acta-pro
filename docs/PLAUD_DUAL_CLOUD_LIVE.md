# ACTA PRO — dos vías de PLAUD

## Cloud: NotePin original 880 (implementado como piloto local)

La grabación se realiza **en el NotePin**. Luego la aplicación oficial la sincroniza con Plaud Cloud; el CLI oficial de PLAUD en Windows consulta los archivos y obtiene una URL temporal. ACTA PRO importa esa grabación y utiliza su pipeline existente con Deepgram y PDF.

Esta vía no requiere PLAUD Embedded ni SDK Bluetooth, y no da transcripción en vivo.

### Desarrollo local

El administrador vincula una sola cuenta docente de ACTA PRO a la cuenta local del CLI oficial. Configure `ACTA_PLAUD_TEACHER_ID` (UUID del perfil) y `ACTA_PLAUD_BRIDGE_KEY` (32 bytes aleatorios en hexadecimal) en el archivo privado `.env.development.local`. El servidor Next y el puente comparten esa configuración. El CLI debe estar instalado y autenticado. La aplicación debe usar `http://127.0.0.1:3188` y Supabase de desarrollo `http://127.0.0.1:54321`.

1. Abra **Iniciar PLAUD Cloud.cmd** en la carpeta `scripts` del proyecto y mantenga la ventana abierta durante la consulta. Si el puente ya está activo, continúe en ACTA PRO.
2. Inicie sesión, elija la reunión y entre en **Grabación**. Registre el consentimiento de sus participantes. En **PLAUD Cloud** el catálogo se carga al entrar. Pulse **Actualizar grabaciones** después de sincronizar.
3. Elija por título y fecha. La duración que publica el CLI está redondeada; se puede corregir. Use **Siguiente** para ver más de 20 grabaciones.
4. Confirme la asociación y pulse **Importar audio sin coste**. El servidor coteja tamaño y SHA-256 con los bytes descargados del Storage privado. El historial conserva el consentimiento de los participantes y la confirmación del docente para esa importación.
5. Al actualizar el listado, ACTA PRO recupera el estado de cada captura de esta reunión. Una importación interrumpida se señala para revisión. Una captura importada ofrece la transcripción con confirmación de gasto. No se solicita automáticamente.

Las consultas del navegador se dirigen a la misma aplicación. Solo el servidor se comunica con el puente de loopback; el puente no recibe el token docente. Los títulos proceden del listado oficial, que puede abreviarlos. El estado de importación pertenece a ACTA PRO. La sesión de la cuenta PLAUD corresponde al perfil del sistema operativo que ejecuta el puente.

### Vinculación del docente en desarrollo

Si aparece **Sin vincular**, el docente aún no tiene acceso al catálogo. Para preparar el acceso de Ana Pérez, el administrador debe confirmar con ella la titularidad de la cuenta PLAUD y el permiso para asociarla al perfil local de Ana. Cierre el puente, autentique el CLI oficial con esa cuenta en un perfil de Windows dedicado y verifique su identidad con la aplicación oficial. Solo entonces configure el UUID docente de Ana en el archivo privado indicado arriba, renueve la clave compartida y vuelva a iniciar la aplicación y el puente con la misma configuración. La asignación es exclusiva: sustituir el UUID cambia qué docente puede consultar ese puente. Cierre el puente antes de cambiar de cuenta PLAUD en Windows.

El puente admite originales de hasta 45 MiB. Reconoce WAV, MP3, M4A/MP4, Ogg y WebM compatibles con el bucket. El cargador manual admite hasta 50 MiB y envía los archivos mayores de 4 MB directamente a Storage mediante una autorización de carga temporal.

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
