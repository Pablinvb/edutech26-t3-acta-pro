# Sincronización personal de PLAUD

Este flujo se importa inactivo. Requiere n8n autoalojado en el equipo de la cuenta PLAUD, el CLI oficial autenticado por su titular y una sesión de ACTA PRO del mismo docente. Ejecuta n8n desde el directorio del proyecto con el agente instalado. El nodo Execute Command requiere una instancia de confianza con esa capacidad habilitada. El flujo no es compatible con n8n Cloud.

Configura ACTA_PRO_URL con el origen HTTPS de ACTA PRO y proporciona ACTA_PRO_ACCESS_TOKEN al proceso local mediante el gestor de secretos del equipo. Define ACTA_PLAUD_ACCOUNT_ID con el identificador confirmado en el CLI oficial y ACTA_PLAUD_TEACHER_ID con el usuario de Supabase vinculado. Proporciona también NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY de ese entorno. El agente comprueba ambas identidades antes de publicar el catálogo. La sesión tiene caducidad. Cada docente necesita un entorno de ejecución privado. Usa el disparador manual antes de activar el horario.

El agente consulta el catálogo oficial, sincroniza por identificador y recupera las asociaciones solicitadas por el docente en ACTA PRO. Los errores se consultan en el catálogo. El flujo no guarda datos de ejecución ni llama a servicios de IA. La generación y la revisión continúan en ACTA PRO.
