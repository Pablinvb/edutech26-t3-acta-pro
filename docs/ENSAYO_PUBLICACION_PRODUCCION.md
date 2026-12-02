# Ensayo de publicación y recuperación

## Destinos

El ensayo usa únicamente dos pilas desechables, `acta-release-origin` y `acta-release-restore`, con API local en `127.0.0.1:45521` y `127.0.0.1:45621`. El respaldo se fabrica en la primera con una cuenta, institución, reunión, acta, dos firmas manuscritas y un PDF sintéticos. Se restaura en la segunda. Los permisos de Supabase Auth y Storage se prueban conectándose a la segunda pila con su propia configuración.

Para repetirlo, prepara dos directorios de trabajo separados bajo TEMP, `acta-release-origin-c9288c7` y `acta-release-restore-c9288c7`. En cada uno, copia `supabase/config.jsonc` y las migraciones anteriores a `20261130160000`. Ajusta el `project_id` al nombre de la pila y los puertos de la siguiente tabla. Mantén desactivado el seed y arranca cada pila con `supabase start --workdir <directorio>`. El guion comprueba puertos, nombres, ausencia de usuarios y reuniones y versión de partida antes de escribir.

| Servicio | Origen | Restauración |
| --- | --- | --- |
| API | 45521 | 45621 |
| Postgres | 45522 | 45622 |
| Shadow | 45520 | 45620 |
| Studio | 45523 | 45623 |
| Correo local | 45524 | 45624 |
| Analíticas | 45527 | 45627 |
| Pooler | 45529 | 45629 |

Desde la raíz del repositorio ejecuta `node scripts/rehearse-release.mjs`. El manifiesto compara el volcado y los bytes del PDF antes de la carga. La base restaurada se compara por las columnas preexistentes del acta, sus firmas, el documento y la auditoría. Las columnas nuevas se reflejan en el esquema sin alterar la evidencia anterior. El guion prueba el login restaurado, descarga directa de Storage, rechazo de un cierre sin firmas nuevas, inmutabilidad y desistimiento de la rectificación sintética.

Las claves para las pruebas se leen por separado con `supabase status -o env --workdir <directorio de restauración>`. Pásalas al proceso mediante `ACTA_TEST_API_URL`, `ACTA_TEST_ANON_KEY`, `ACTA_TEST_SERVICE_KEY` y fija `ACTA_DB_CONTAINER=supabase_db_acta-release-restore`. Ejecuta `npm run test:security`, `npm run test:integration`, `npm run test:concurrency` y `npm run test:e2e:local` con `ACTA_ALLOW_PAID_TESTS=0`. La suite crea instituciones y cuentas sintéticas distintas del registro restaurado.

## Orden definitivo

Verifica que el último identificador aplicado sea `20261130091500` y compara el historial completo con el repositorio, incluidos los nombres y posibles discrepancias del historial. Conserva el estado y las huellas antes y después de cada paso.

| Orden | Migración | Dependencia y verificación |
| --- | --- | --- |
| 1 | `20261130160000_minutes_rectification` | Requiere firma manuscrita y actas originales. Crea el listado, las relaciones entre versiones y el sellado por versión. |
| 2 | `20261130161000_rectifying_transitions` | Requiere el estado del paso 1. Completa la máquina de estados. |
| 3 | `20261201030000_minutes_sources_and_agenda_privacy` | Usa el sellado del paso 1. Verificar procedencia, agenda privada y auditoría de lectura. |
| 4 | `20261202040000_plaud_notes_and_speakers` | Requiere capturas y sus referencias. Verificar acceso de la persona responsable y aislamiento del contenido bruto. |
| 5 | `20261202041000_plaud_content_writer` | Requiere las tablas del paso 4. Verificar que la escritura sea exclusiva del rol de servicio. |
| 6 | `20261202050000_plaud_partial_reimport` | Reemplaza el escritor del paso 5. Verificar que una importación parcial conserve las piezas omitidas. |
| 7 | `20261202060000_protect_and_commit_minutes_source` | Requiere la procedencia del paso 3. Verificar la creación atómica y que el texto literal no sea consultable por perfiles autenticados. |
| 8 | `20261202061000_restore_signing_preconditions` | Requiere los pasos 1 y 2. Verificar el rechazo de la transición `signed` sin firmas de la versión vigente. |
| 9 | `20261202062000_atomic_plaud_import` | Requiere el escritor del paso 6. Verificar que metadatos, huellas, contenido y auditoría se escriban juntos. |

Mantén cerradas las escrituras durante toda la secuencia. Tras el paso 2 y antes del 8 hay una ventana sin la comprobación de firmas en la transición. Evita publicar la aplicación a mitad de la secuencia y verifica la historia y las guardas con el esquema completo.

## Respaldo y secuencia de publicación

1. Identifica el deploy vigente y los consumidores de escritura, incluidos trabajos de fondo y agentes. Antes de una ventana aprobada, ensaya la configuración del [Preview aislado](NETLIFY_PREVIEW_AISLADO.md) y verifica Auth, firma y PDF con datos sintéticos.
2. Al comenzar la ventana aprobada, suspende escrituras, encolado e importaciones. Toma un respaldo consistente con registro temporal, huellas, historial y roles. Incluye `public`, el esquema `acta_private`, las cuentas y la configuración de Auth necesaria para restaurar accesos. Conserva variables y claves por separado en el gestor autorizado.
3. Exporta también los bytes de Storage privado. El volcado de Postgres no los incluye. El guion histórico `backup-remote.mjs` coteja los PDF del bucket `acta-documents`. Inventaría los demás buckets y conserva cada objeto necesario, incluido `acta-audio-recovery` si se usa. Verifica permisos y SHA-256 contra el manifiesto. [Copias de bases y Storage en Supabase](https://supabase.com/docs/guides/platform/backups)
4. Verifica una restauración en un entorno autorizado. Para pruebas generales usa el respaldo sintético del ensayo. Si hace falta un respaldo anonimizado, conserva las referencias entre filas y sustituye también texto libre, indicaciones de salud, audio y PDF con datos sintéticos y huellas propias. No traslades expedientes reales al Preview.
5. Aplica las nueve migraciones solo con aprobación explícita y un respaldo restaurado. Comprueba historial, RLS, permisos y huellas antes de abrir escrituras. Después de promover la aplicación autorizada, valida acceso protegido, Auth, navegación, disponibilidad del archivo mediante descarga autenticada y el despacho de Netlify. Reserva toda operación que genere gasto para una autorización específica.

## Recuperación según el punto de fallo

- **Migración a medias.** Mantén suspendidas las escrituras. Compara el esquema y el historial de migraciones, identifica el último paso completo y revisa la transacción del paso fallido. Reanuda hacia delante cuando la causa se haya corregido y probado sobre una copia aislada.
- **Falla la aplicación con el esquema completo.** Recupera el deploy anterior únicamente después de comprobar que es compatible con el esquema actualizado. Revisa login, acceso al archivo y rutas privadas. La reversión de un deploy no revierte el esquema.
- **Falla la integridad del esquema o de los datos.** Escala al responsable. Restaura el respaldo y el Storage en un destino autorizado separado, reconcilia los cambios posteriores y verifica usuarios, permisos, referencias, versiones, auditoría y SHA-256 antes de cambiar el destino. El cambio de destino requiere autorización.
- **Falla una rectificación.** Si quedó abierta y carece de firmas y PDF final, el responsable puede desistir mediante el RPC previsto. El original, sus firmas y su PDF deben seguir accesibles. Si la versión ya quedó sellada, conserva las dos versiones y abre una nueva rectificación cuando corresponda.

El SQL histórico `REVERSION_PLAUD_RECTIFICACION.sql` cubre solo las seis primeras migraciones y elimina evidencias propias de esas funciones. Las tres nuevas cambian dependencias y permisos. El procedimiento para las nueve es recuperación hacia delante o restauración verificada. Evita usar el SQL histórico como reversión de la versión completa.
