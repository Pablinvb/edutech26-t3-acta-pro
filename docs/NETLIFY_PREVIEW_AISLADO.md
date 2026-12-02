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

El comando de compilación de Netlify comprueba el aislamiento antes de crear nuevas previsualizaciones. La comprobación exige el host Supabase indicado y rechaza el host de producción o las claves de integraciones enumeradas. Confirma por separado que ambas claves Supabase pertenecen al proyecto de pruebas y que se han configurado los ámbitos de compilación y funciones correctos. El guardado de audio y la transcripción sintética se prueban por separado. Si la interfaz muestra que falta Deepgram, usa la transcripción sintética de prueba y evita agregar una credencial de pago.

La protección nueva se aplica al compilar. El borrador existente conserva su configuración original. Mantén la protección de acceso y reserva las pruebas en Netlify hasta comprobar el proyecto y las claves aisladas.
