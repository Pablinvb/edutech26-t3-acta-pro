# PLAUD 880 y transferencia a ACTA PRO

Consulta de fuentes oficiales del 28 de noviembre de 2026. El prefijo 880 por sí solo no permite confirmar el modelo. Comprobar el nombre en la aplicación o en el embalaje. ACTA PRO aún no ha recibido audio de ese aparato.

| Vía | Qué permite y cuándo |
| --- | --- |
| Embedded | Note Pro y NotePin S. La aplicación nativa recibe el aviso de fin y puede iniciar la exportación por BLE o Wi-Fi. El ejemplo muestra PCM para una forma de onda, sin demostrar transmisión continua hasta ACTA PRO. Note y NotePin originales están excluidos. |
| Sincronización del NotePin original | Con firmware actualizado, Wi-Fi de 2,4 GHz configurado, alimentación y grabación detenida, puede subir automáticamente a Plaud Cloud. La carga y la conectividad condicionan la demora. |
| CLI o MCP oficial | Una cuenta autorizada puede enumerar grabaciones sincronizadas y obtener una URL temporal de audio (24 h). Una integración por sondeo podría importar grabaciones nuevas. Quedan por probar el plan de cuenta, disponibilidad de audio, demora y asociación inequívoca con la reunión. |
| Transcription API | Procesa audio ya transferido mediante credenciales de socio. La consulta de estado corresponde al trabajo de transcripción. No se encontró un webhook de servidor que anuncie la parada de este dispositivo. |

Para un 880 sin modelo confirmado queda bloqueada la promesa de transferencia inmediata. Si es un NotePin original se puede evaluar la sincronización durante la carga con audio ficticio, seguida de lectura desde la cuenta. La importación histórica por sí sola no cubre el requisito.

Fuentes: [modelos compatibles](https://docs.plaud.ai/plaud-embedded/devices), [sincronización del SDK](https://docs.plaud.ai/plaud-embedded/background-syncs), [sincronización durante la carga](https://support.plaud.ai/hc/en-us/articles/11681029415439-How-to-enable-Sync-to-cloud-while-charging-transfer), [CLI](https://docs.plaud.ai/plaud-mcp-cli/cli), [MCP](https://docs.plaud.ai/plaud-mcp-cli/mcp).

## Android desde Windows y distribución

La referencia Kotlin se abre en Android Studio con JDK 17, compileSdk 34 y minSdk 21. La compilación usa Gradle. Las pruebas de BLE requieren un teléfono físico ARM, un dispositivo compatible y un token de socio. La plantilla distribuye el AAR compilado; Apache 2.0 cubre la plantilla y el binario tiene licencia propietaria separada. Antes de distribuir una aplicación comercial se necesitan las condiciones del socio y permiso de redistribución aplicable. Las claves de la API de transcripción de ACTA PRO permanecen en el servidor. [Repositorio oficial](https://github.com/Plaud-AI/plaud-sdk-public)

## Créditos

PAYG incluye 50 dispositivos vinculados simultáneamente y 300 horas gratuitas tras vincular un dispositivo. El contador de dispositivos usa el máximo del mes. El exceso se factura mensualmente a USD 15 por dispositivo conectado al mes y USD 0,28 por hora. PLAUD no promete una renovación mensual de las 300 horas. La licencia comercial del AAR y el acceso de socio son cuestiones separadas de estos precios. [Tarifas oficiales](https://dev.plaud.ai/pricing/) y [reglas de facturación](https://docs.plaud.ai/plaud-embedded/billing)

## Diagnóstico posterior

Con credenciales oficiales en el entorno, definir PLAUD_CLIENT_ID, PLAUD_CLIENT_API_KEY y PLAUD_TRANSCRIPTION_ID para un trabajo ficticio existente y ejecutar `npm run plaud:diagnostico`. Solo consulta ese trabajo. Una respuesta pendiente aún no valida la estructura final ni las unidades de tiempo. El comando termina con estado distinto de cero si no pudo comprobar el contrato completo.

La plantilla de referencia usa `transcription_id` o `data.task_id` al encargar el trabajo y `data.results` con `speaker_id` al recogerlo. Se ensayaron esas estructuras con respuestas ficticias. [Cliente oficial de referencia](https://github.com/Plaud-AI/plaud-sdk-public/blob/main/ios/PlaudTemplateApp/Managers/PlaudAPIService.swift)
