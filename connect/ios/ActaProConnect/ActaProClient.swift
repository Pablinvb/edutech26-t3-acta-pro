import Foundation

/// Cliente de los endpoints de captura de ACTA PRO.
///
/// **Estos endpoints son de ACTA PRO, no de PLAUD.** No imitan la API oficial y
/// no se parecen a ella: son el contrato entre este cliente y su propio
/// servidor. Las llamadas a PLAUD -subir el audio con el token del usuario- son
/// otra cosa y viven en otro sitio.
///
/// Las rutas de aquí las comprueba `tests/unit/connect-contract.test.ts` contra
/// los archivos de ruta reales del servidor. Si alguien renombra una ruta en
/// Next y se olvida de esta, la prueba falla en el repositorio en lugar de
/// fallar en una reunión.
///
/// La biblioteca y su contrato se compilan en el workflow Connect iOS.
struct ActaProClient {
    let baseURL: URL
    /// Sesión de la persona que inició sesión en ACTA PRO. Misma identidad que
    /// en el navegador: la autorización por institución la resuelve el servidor
    /// con las reglas que ya tiene, no este cliente.
    let accessToken: String

    // MARK: - Rutas
    //
    // Se declaran en un sitio y no se construyen a mano en cada llamada: una
    // ruta escrita a mano en siete sitios es una ruta mal escrita en uno.
    enum Ruta {
        static let sesiones = "/api/capture/sessions"
        static func sesion(_ id: String) -> String { "/api/capture/sessions/\(id)" }
        static func dispositivo(_ id: String) -> String { "/api/capture/sessions/\(id)/device" }
        static func latido(_ id: String) -> String { "/api/capture/sessions/\(id)/heartbeat" }
        static func grabacion(_ id: String) -> String { "/api/capture/sessions/\(id)/recording" }
        static func audio(_ id: String) -> String { "/api/capture/sessions/\(id)/audio" }
        static func transcripcion(_ id: String) -> String { "/api/capture/sessions/\(id)/transcription" }
        static func segmentos(_ id: String) -> String { "/api/capture/sessions/\(id)/segments" }
    }

    // MARK: - Modelos

    struct Sesion: Codable {
        let id: String
        let meetingId: String
        let state: CaptureState
        let deviceModel: String?
        let failureReason: String?

        enum CodingKeys: String, CodingKey {
            case id
            case meetingId = "meeting_id"
            case state
            case deviceModel = "device_model"
            case failureReason = "failure_reason"
        }
    }

    struct RespuestaSesion: Codable {
        let session: Sesion
        /// `false` cuando la clave de idempotencia ya existía: el reintento
        /// llegó tarde y esta es la sesión que ya se había abierto.
        let creada: Bool?
    }

    struct RespuestaDeLatido: Codable {
        let siguienteEnSegundos: Int

        enum CodingKeys: String, CodingKey {
            case siguienteEnSegundos
        }
    }

    struct DestinoDeAudio: Codable {
        let path: String
        let token: String
        let bucket: String
    }

    enum ErrorDeCaptura: Error {
        /// El servidor explicó por qué no se puede. El texto es para enseñarlo.
        case rechazado(estado: Int, mensaje: String)
        case respuestaIlegible
    }

    // MARK: - Operaciones

    /// Abre una sesión de captura, o recupera la que ya se abrió con esta clave.
    ///
    /// `idempotencyKey` **tiene que sobrevivir a los reintentos de la
    /// aplicación**. Si se regenerara en cada intento, cada reintento abriría
    /// una sesión distinta y la idempotencia no serviría de nada: hay que
    /// guardarla en disco junto con la reunión, no en memoria.
    func abrirSesion(meetingId: String, idempotencyKey: String) async throws -> RespuestaSesion {
        try await enviar(
            Ruta.sesiones,
            metodo: "POST",
            cuerpo: [
                "meetingId": meetingId,
                "source": "plaud",
                "idempotencyKey": idempotencyKey,
            ]
        )
    }

    /// Pide vincular el dispositivo.
    ///
    /// Se envían **los tres primeros dígitos** del número de serie, no el
    /// número completo: el completo identifica un aparato concreto y el
    /// servidor no lo necesita para decidir si el modelo está soportado.
    ///
    /// Hoy esto responde 409 con el motivo. No es un error de la aplicación: es
    /// la respuesta correcta mientras falten la confirmación del modelo, las
    /// credenciales de socio o esta propia aplicación. El motivo se enseña tal
    /// como llega, sin reinterpretarlo.
    func vincular(sesion id: String, prefijoSerie: String) async throws -> RespuestaSesion {
        try await enviar(Ruta.dispositivo(id), metodo: "POST", cuerpo: ["prefijoSerie": prefijoSerie])
    }

    /// Envía actividad y devuelve el intervalo sugerido para el siguiente latido.
    func latir(sesion id: String) async throws -> RespuestaDeLatido {
        try await enviar(Ruta.latido(id), metodo: "POST", cuerpo: [:])
    }

    /// La tarea propietaria cancela este bucle cuando termina la captura.
    func mantenerLatido(sesion id: String) async throws {
        while !Task.isCancelled {
            let espera: Int
            do {
                let respuesta = try await latir(sesion: id)
                espera = min(900, max(60, respuesta.siguienteEnSegundos))
            } catch is URLError {
                try Task.checkCancellation()
                espera = 60
            } catch ErrorDeCaptura.rechazado(let estado, _) where estado == 429 || estado >= 500 {
                espera = 60
            }
            try await Task.sleep(nanoseconds: UInt64(espera) * 1_000_000_000)
        }
    }

    func iniciarGrabacion(sesion id: String) async throws -> RespuestaSesion {
        try await enviar(Ruta.grabacion(id), metodo: "POST", cuerpo: ["action": "start"])
    }

    func detenerGrabacion(sesion id: String, duracionSegundos: Double) async throws -> RespuestaSesion {
        try await enviar(
            Ruta.grabacion(id),
            metodo: "POST",
            cuerpo: ["action": "stop", "duracionSegundos": duracionSegundos]
        )
    }

    /// Pide un destino privado para subir el audio.
    ///
    /// El audio **no se manda al servidor de ACTA PRO**: se sube directamente
    /// al almacenamiento con este permiso de un solo uso. Hacer de intermediario
    /// de un archivo grande no añade ninguna garantía, y el cuerpo que admite
    /// una función del servidor deja el tope real en unos 4,5 MB.
    func destinoDeAudio(sesion id: String) async throws -> DestinoDeAudio {
        try await enviar(Ruta.audio(id), metodo: "POST", cuerpo: [:])
    }

    /// Confirma la transferencia con su huella.
    ///
    /// El `sha256` no es decorativo: es lo único que distingue «se transfirió»
    /// de «se dijo que se transfirió», y el servidor lo coteja contra el
    /// archivo que llegó.
    func confirmarAudio(sesion id: String, bytes: Int, sha256: String) async throws -> RespuestaSesion {
        try await enviar(Ruta.audio(id), metodo: "PATCH", cuerpo: ["bytes": bytes, "sha256": sha256])
    }

    /// Solicita la transcripción. Una sola vez por captura: la segunda la
    /// rechaza el servidor, porque cada transcripción se paga.
    func solicitarTranscripcion(sesion id: String, proveedor: String = "plaud") async throws -> Data {
        try await crudo(Ruta.transcripcion(id), metodo: "POST", cuerpo: ["proveedor": proveedor])
    }

    /// Consulta el progreso. Para PLAUD, cada llamada pregunta una vez a su
    /// plataforma: la espera de veinte minutos repartida en consultas, porque
    /// PLAUD no tiene webhooks.
    func consultarProgreso(sesion id: String) async throws -> Data {
        try await crudo(Ruta.transcripcion(id), metodo: "GET", cuerpo: nil)
    }

    /// Entrega una transcripción que esta aplicación obtuvo por su cuenta.
    ///
    /// Se manda la respuesta **tal como la devolvió PLAUD**, sin normalizarla
    /// aquí. La traducción a segmentos vive en el servidor, en un solo archivo:
    /// escribirla también en Swift sería tenerla dos veces y descubrir que
    /// discrepan el día que PLAUD cambie un nombre de campo.
    func entregarSegmentos(sesion id: String, respuestaDePlaud: Data) async throws -> Data {
        var peticion = try peticionBase(Ruta.segmentos(id), metodo: "POST")
        let envoltorio = ["respuesta": try JSONSerialization.jsonObject(with: respuestaDePlaud)]
        peticion.httpBody = try JSONSerialization.data(withJSONObject: envoltorio)
        return try await ejecutar(peticion)
    }

    /// Cancela la captura y libera la reunión.
    func cancelar(sesion id: String) async throws -> Data {
        try await crudo(Ruta.sesion(id), metodo: "DELETE", cuerpo: nil)
    }

    // MARK: - Transporte

    private func peticionBase(_ ruta: String, metodo: String) throws -> URLRequest {
        var peticion = URLRequest(url: baseURL.appendingPathComponent(ruta))
        peticion.httpMethod = metodo
        peticion.setValue("Bearer \(accessToken)", forHTTPHeaderField: "Authorization")
        peticion.setValue("application/json", forHTTPHeaderField: "Content-Type")
        // Una reunión escolar puede tener mala cobertura; el reintento lo decide
        // quien llama, con la misma clave de idempotencia.
        peticion.timeoutInterval = 30
        return peticion
    }

    private func ejecutar(_ peticion: URLRequest) async throws -> Data {
        let (datos, respuesta) = try await URLSession.shared.data(for: peticion)
        guard let http = respuesta as? HTTPURLResponse else { throw ErrorDeCaptura.respuestaIlegible }

        if http.statusCode >= 400 {
            // El servidor manda un mensaje pensado para enseñarse. Se usa ese y
            // no uno propio: si el motivo es que falta una credencial o que el
            // modelo no está soportado, quien lo lea necesita saberlo.
            let mensaje =
                (try? JSONSerialization.jsonObject(with: datos) as? [String: Any])?["error"] as? String
            throw ErrorDeCaptura.rechazado(
                estado: http.statusCode,
                mensaje: mensaje ?? "El servidor rechazó la operación."
            )
        }
        return datos
    }

    private func crudo(_ ruta: String, metodo: String, cuerpo: [String: Any]?) async throws -> Data {
        var peticion = try peticionBase(ruta, metodo: metodo)
        if let cuerpo { peticion.httpBody = try JSONSerialization.data(withJSONObject: cuerpo) }
        return try await ejecutar(peticion)
    }

    private func enviar<T: Decodable>(
        _ ruta: String,
        metodo: String,
        cuerpo: [String: Any]?
    ) async throws -> T {
        let datos = try await crudo(ruta, metodo: metodo, cuerpo: cuerpo)
        do {
            return try JSONDecoder().decode(T.self, from: datos)
        } catch {
            throw ErrorDeCaptura.respuestaIlegible
        }
    }
}
