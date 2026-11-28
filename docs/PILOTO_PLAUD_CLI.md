# Piloto real PLAUD 880 → ACTA PRO

Este puente no usa PLAUD Embedded, no controla Bluetooth, no inicia la grabación física, y no exige credenciales comerciales de socio. Usa **PLAUD CLI oficial autenticado en el equipo** para recuperar el audio que ya sincronizó el NotePin original. Después envía el audio a la sesión privada de ACTA PRO y solicita transcripción real mediante Deepgram. La IA, los hablantes y el PDF utilizan las pantallas existentes.

## Requisitos

- Node.js >=20; una instancia **de pruebas** de ACTA PRO conectada a Supabase, con las migraciones de captura aplicadas. El CI no implica que estén aplicadas en el entorno remoto.
- Docente existente autenticable con Supabase Auth, reunión cuyo docente tiene acceso, y **consentimiento explícito de todos los participantes** antes de grabar.
- Deepgram configurado en la instancia de ACTA PRO. La transcripción real puede consumir créditos; la simulada no cumple el objetivo de prueba.
- Archivo real breve que ya aparezca en la cuenta PLAUD. Este puente admite hasta 45 MiB. Para una reunión larga, adaptar a una carga por streaming/chunks y probar esos límites, no quitar el control de tamaño.
- No utilizar datos de alumnos ni reuniones privadas durante el piloto.

## Preparación en Windows PowerShell

```powershell
npm install -g @plaud-ai/cli
plaud login
plaud files
```

No copies el enlace temporal de audio en chats, logs ni tickets. El comando de importación lo captura automáticamente y nunca debe imprimirlo.

Configurar localmente las variables siguientes en el proceso de terminal, sin ponerlas en GitHub:

```powershell
$env:ACTA_PRO_URL="http://localhost:3000"
$env:NEXT_PUBLIC_SUPABASE_URL="URL_DE_SUPABASE_DE_PRUEBAS"
$env:NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="CLAVE_PUBLICA"
$env:ACTA_PRO_EMAIL="DOCENTE_DE_PRUEBAS"
$env:ACTA_PRO_PASSWORD="CONTRASENA_LOCAL"
$env:ACTA_PRO_PILOT_CONFIRMED="yes"
```

Como alternativa a usuario y contraseña, admite `ACTA_PRO_ACCESS_TOKEN` de una sesión docente temporal. Nunca uses `service_role` como token de usuario.

Ejecuta después, con datos autorizados:

```powershell
npm run plaud:import:cli -- --meeting UUID_REUNION --file ID_GRABACION --seconds DURACION_REAL
```

`--seconds` admite decimales. Mida el archivo, pues el listado del CLI muestra segundos redondeados. El comando calcula el SHA-256, abre una captura con fuente `archivo`, registra su duración y confirma la transferencia a Storage privado. Guarde el identificador de sesión que imprime. Tras obtener autorización expresa para el gasto, ejecute:

```powershell
npm run plaud:import:cli -- --meeting UUID_REUNION --file ID_GRABACION --seconds DURACION_REAL --session UUID_SESION --transcribe
```

La segunda llamada verifica la asociación de la captura con el archivo y la reunión antes de solicitar Deepgram. Reutiliza el audio guardado. Con Supabase local, el servidor envía los bytes al proveedor porque una URL de loopback solo es accesible desde el equipo. Mantenga las credenciales de la instancia local en el entorno del proceso si `.env.local` apunta a otro proyecto.

## Límites y seguridad

- Este camino es **grabación → sincronización PLAUD → importación → transcripción**, no transcripción en directo ni sincronización automática sin intervención. El script es una primera prueba reproducible, no un servicio autónomo.
- La carga a Storage es directa y privada. El servidor comprueba existencia/tamaño; el SHA-256 se registra para una comprobación posterior, no constituye por sí solo una verificación criptográfica servidor-servidor.
- El ID de grabación de PLAUD y el ID de reunión generan una clave de idempotencia determinista. Si el proceso falla después de iniciar la captura, revisar la sesión existente; el script **no reanuda automáticamente** para evitar doble llamada a Deepgram. La petición de transcripción tiene reserva de proveedor.
- El sistema comprueba consentimiento en el endpoint start, requiere identidad docente válida y bloquea el acceso entre instituciones.
- La descarga usa la URL HTTPS devuelta por el CLI local ya autenticado; este script no acepta URLs arbitrarias introducidas por HTTP.
- No introducir credenciales ni URLs prefirmadas en el repositorio público. No sincronizar una reunión privada con un proveedor sin autorización y condiciones adecuadas.
- El test unitario `npm run test:plaud:cli` es de parsing y argumentos; no acredita una ejecución real del flujo. La prueba real debe hacerse con una grabación corta y una reunión ficticia con consentimiento.

## Próximo paso para automatización

Un proceso local con cuenta PLAUD autorizada podría consultar `plaud files` a intervalos, detectar IDs nuevos y pedir una **asignación explícita reunión ↔ archivo** antes de transferir. No debe inferir automáticamente la reunión por fecha. Requiere token personal local y gestión de revocación; no intentar ejecutar el CLI de una cuenta personal en Netlify, ni copiar sus credenciales al servidor. Ninguna integración con n8n está incluida.
