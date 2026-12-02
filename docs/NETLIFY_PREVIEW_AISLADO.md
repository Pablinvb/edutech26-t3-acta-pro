# Previsualización aislada en Netlify

El borrador existente y producción comparten el proyecto de Supabase y las claves de Anthropic y Deepgram. Responde con la protección de Netlify. Las pruebas con autenticación y escritura se ejecutan en la pila local con datos sintéticos.

Para habilitar un nuevo borrador, prepara un proyecto Supabase exclusivo para pruebas, aplica las migraciones validadas en orden y configura solo cuentas, institución y audios sintéticos. Configura en Netlify el contexto `deploy-preview` y, si se usa, `branch-deploy`.

| Variable | Valor de previsualización |
| --- | --- |
| `ACTA_PREVIEW_SUPABASE_REF` | Referencia del proyecto aislado |
| `NEXT_PUBLIC_SUPABASE_URL` | URL HTTPS del mismo proyecto |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Clave pública del proyecto de pruebas |
| `SUPABASE_SERVICE_ROLE_KEY` | Clave privada del proyecto de pruebas, con alcance de servidor |
| `NEXT_PUBLIC_APP_URL` | Origen de previsualización autorizado para Supabase Auth |
| `DEMO_MODE` | `false`, para probar Auth y Storage reales |
| `ACTA_MINUTES_PROVIDER` | `simulado` |
| `ACTA_PLAUD_CATALOGUE` | `false` |
| `ANTHROPIC_API_KEY`, `DEEPGRAM_API_KEY`, `RESEND_API_KEY`, `GOOGLE_CLIENT_SECRET`, `RUNACHAY_API_KEY`, `ACTA_PLAUD_BRIDGE_KEY` | Restringir al contexto autorizado de producción y excluir de los contextos de prueba |

Las opciones sin secretos también están fijadas en `netlify.toml` para ambos contextos. Configura la referencia del proyecto y las dos claves en los ámbitos Build y Functions del Preview. La aplicación valida el aislamiento al arrancar y permite Auth y Storage sin claves de IA. El comando de compilación de Netlify comprueba el aislamiento antes de crear nuevas previsualizaciones. La comprobación exige el host Supabase indicado y rechaza el host de producción o las claves de integraciones enumeradas. Confirma por separado que ambas claves Supabase pertenecen al proyecto de pruebas y que se han configurado los ámbitos de compilación y funciones correctos. El guardado de audio y la transcripción sintética se prueban por separado. Si la interfaz muestra que falta Deepgram, usa la transcripción sintética de prueba y evita agregar una credencial de pago.

La protección nueva se aplica al compilar. El borrador existente conserva su configuración original. Mantén la protección de acceso y reserva las pruebas en Netlify hasta comprobar el proyecto y las claves aisladas.


## Lista de activación

1. Identifica un proyecto independiente autorizado. Confirma su plan antes de crear recursos. Aplica el historial completo sobre una base vacía siguiendo el [orden de publicación](ENSAYO_PUBLICACION_PRODUCCION.md).
2. Conserva los buckets privados de las migraciones y crea una cuenta e institución de prueba. Habilita la firma manuscrita solo en esa institución de prueba. Registra el origen exacto del borrador en Auth para cualquier callback necesario.
3. Configura los valores y ámbitos desde el panel de Netlify. Antes de construir, comprueba con cada clave que Auth responde en el proyecto aislado y que el acceso de servicio está limitado a ese proyecto. Conserva los valores en Netlify y verifica los contextos sin imprimirlos. [Contextos y ámbitos de Netlify](https://docs.netlify.com/build/environment-variables/overview/)
4. Tras un deploy protegido, inicia sesión con la cuenta sintética. Verifica que la descarga sin sesión se rechace, que el PDF firmado se descargue con sesión y que la huella coincida. Comprueba en el proyecto de Preview que solo las filas sintéticas del ensayo cambiaron.

Estado de activación: configuración preparada en el repositorio. La referencia, las claves del proyecto separado y la activación del borrador quedan pendientes de aprovisionamiento autorizado.
