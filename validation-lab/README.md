# ACTA PRO · Validation Lab

Laboratorio independiente de validación del MVP. Aplicación estática sin dependencias, sin servidor y sin credenciales.

## Ejecución
Abre index.html junto con styles.css y app.js en un navegador moderno, preferiblemente mediante un servidor HTTP estático. Para publicar en Netlify sin cambiar el sitio principal, crea otro sitio y despliega exclusivamente esta carpeta (por ejemplo, mediante carga manual de la carpeta en Netlify Drop). No modificar la configuración de producción del repositorio.

## Protocolo
Estudio piloto comparativo de medidas repetidas, con análisis AS-IS / TO-BE y estudio de tiempos y movimientos.
1. Preparar dos reuniones ficticias equivalentes (duración, cantidad de participantes, acuerdos y destinatarios). No utilizar información real de menores.
2. Registrar el mismo código de participante y par para ambas pruebas; mantener rol, contexto y orden. Alternar A primero y B primero entre participantes.
3. AS-IS: coordinación activa mediante Runachay, solicitud del formato físico en recepción, registro de fecha/hora/estudiante/participantes/motivo, conversación y documentación, acuerdos, firmas, traslado a impresora, copias y distribución al responsable, tutor, DECE e inspección según el caso.
4. TO-BE: ejecutar ACTA PRO real con consentimiento de grabación, revisión humana, firmas y distribución según las funciones efectivamente disponibles. Registrar los pasos manuales que sigan siendo necesarios. El laboratorio mide; no reemplaza ACTA PRO.
5. El observador alterna cronómetros para registrar intervalos no superpuestos. Durante la conversación, distinguir documentación activa de atención; esta clasificación aproxima el uso del tiempo y no mide por sí sola la carga cognitiva simultánea. Separar espera operativa y excluir el tiempo calendario entre reuniones.
6. Marcar No aplica únicamente para actividades ausentes; si una actividad no pudo observarse, no presentar la medición como completa. Registrar hojas reales (incluido original), desplazamientos, esfuerzo y calidad con criterios comunes.
7. Exportar CSV y respaldo JSON al terminar. Usar un dispositivo o combinar respaldos JSON. El almacenamiento local no es un sistema de auditoría inmutable; las mediciones son observacionales.

## Caso sugerido
Estudiante ficticio E-01, seguimiento académico, cuatro acuerdos: entrega de pendientes el 4 de diciembre, supervisión diaria de agenda por representante, material de refuerzo por docente y seguimiento el 11 de diciembre. Preparar un segundo caso equivalente con nombres ficticios y fechas distintas. Definir previamente los hechos esperados y destinatarios de cada acta. Mantener iguales los requisitos de firma y distribución. Consentimiento de los participantes para cualquier grabación.

## Indicadores
- Promedio de segundos administrativos activos por modelo, solo pares completos.
- Reducción = (promedio AS-IS - promedio TO-BE) / promedio AS-IS × 100.
- Atención y espera separadas, calidad de 0 a 10, hojas y traslados.
- El laboratorio comienza sin mediciones. No presentar hipótesis como resultados.

## Privacidad y limitaciones
No registrar nombres, audios, transcripciones ni información sensible en esta herramienta. No subir respaldos con datos personales al repositorio público. No hay sincronización, autenticación ni integración automática con ACTA PRO. La medición activa no se recupera después de cerrar o recargar la página. Los datos guardados pueden perderse si se limpia el navegador. Una muestra pequeña no permite generalizar los resultados.

## Comprobación manual
- Registrar un participante y un par; comprobar que el cronómetro cambia de etapa sin solapamiento.
- Confirmar que las etapas pendientes impiden finalizar.
- Guardar AS-IS y confirmar que todavía no hay reducción comparativa.
- Guardar TO-BE del mismo par y verificar los cálculos.
- Recargar y verificar persistencia; exportar CSV y JSON.
- Importar JSON en otro navegador y comprobar deduplicación.
- Probar en móvil y escritorio.
