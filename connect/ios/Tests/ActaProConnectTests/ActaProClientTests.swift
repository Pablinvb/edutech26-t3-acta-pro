import XCTest

@testable import ActaProConnect

/// El cliente de los endpoints de ACTA PRO.
///
/// Lo que se puede comprobar sin red y sin servidor es justamente lo que más se
/// rompe: las rutas y la forma del JSON. Si una clave de `CodingKeys` no
/// coincide con la que manda el servidor, el campo llega `nil` y el fallo
/// aparece mucho después, como un dato que falta sin motivo aparente.
///
/// Lo que **no** se comprueba aquí es la red. `ActaProClient` usa
/// `URLSession.shared` directamente, de modo que no hay dónde inyectar un
/// doble. Hacerlo inyectable es un cambio razonable para cuando exista la
/// aplicación; mientras el cliente solo se usa desde un sitio, montar la
/// abstracción ahora sería trabajo sin uso.
final class ActaProClientTests: XCTestCase {

    private let identificador = "11111111-2222-4333-8444-555555555555"

    // MARK: - Rutas

    func testLatido() throws {
        XCTAssertEqual(ActaProClient.Ruta.latido(identificador), "/api/capture/sessions/\(identificador)/heartbeat")
        let json = Data(#"{"siguienteEnSegundos":300}"#.utf8)
        XCTAssertEqual(try JSONDecoder().decode(ActaProClient.RespuestaDeLatido.self, from: json).siguienteEnSegundos, 300)
    }

    func testLasRutasSonLasDelServidor() {
        XCTAssertEqual(ActaProClient.Ruta.sesiones, "/api/capture/sessions")
        XCTAssertEqual(
            ActaProClient.Ruta.sesion(identificador),
            "/api/capture/sessions/\(identificador)"
        )
        XCTAssertEqual(
            ActaProClient.Ruta.dispositivo(identificador),
            "/api/capture/sessions/\(identificador)/device"
        )
        XCTAssertEqual(
            ActaProClient.Ruta.grabacion(identificador),
            "/api/capture/sessions/\(identificador)/recording"
        )
        XCTAssertEqual(
            ActaProClient.Ruta.audio(identificador),
            "/api/capture/sessions/\(identificador)/audio"
        )
        XCTAssertEqual(
            ActaProClient.Ruta.transcripcion(identificador),
            "/api/capture/sessions/\(identificador)/transcription"
        )
        XCTAssertEqual(
            ActaProClient.Ruta.segmentos(identificador),
            "/api/capture/sessions/\(identificador)/segments"
        )
    }

    /// Todas cuelgan del mismo prefijo. Una que se saliera sería una llamada a
    /// otra parte de la aplicación, probablemente por una errata.
    func testTodasLasRutasCuelganDeCapture() {
        let rutas = [
            ActaProClient.Ruta.sesiones,
            ActaProClient.Ruta.sesion(identificador),
            ActaProClient.Ruta.dispositivo(identificador),
            ActaProClient.Ruta.grabacion(identificador),
            ActaProClient.Ruta.audio(identificador),
            ActaProClient.Ruta.transcripcion(identificador),
            ActaProClient.Ruta.segmentos(identificador),
        ]
        for ruta in rutas {
            XCTAssertTrue(ruta.hasPrefix("/api/capture/"), "\(ruta) no cuelga de /api/capture/")
            XCTAssertFalse(ruta.hasSuffix("/"), "\(ruta) termina en barra")
        }
    }

    // MARK: - Forma del JSON

    /// El cuerpo es el que devuelve `POST /api/capture/sessions` de verdad, con
    /// sus nombres en serpiente. Es la comprobación que detecta un `CodingKeys`
    /// mal escrito.
    func testDecodificaLaRespuestaDeAbrirSesion() throws {
        let json = Data(
            """
            {
              "session": {
                "id": "8e69ceef-cdd4-4cab-a5ad-ffd2b7aa9461",
                "meeting_id": "d86977dc-c777-4444-9abb-394f920f58a3",
                "institution_id": "4eb2b618-cf42-4f34-b15f-b5955f2aa31f",
                "actor_id": "b1811c9f-ce15-4b0b-a4e4-a5f986ba9f6a",
                "source": "plaud",
                "state": "disconnected",
                "device_model": null,
                "idempotency_key": "integral-1",
                "audio_path": null,
                "audio_sha256": null,
                "provider": null,
                "provider_transcription_id": null,
                "failure_reason": null,
                "created_at": "2026-11-28T00:00:00.000Z",
                "updated_at": "2026-11-28T00:00:00.000Z"
              },
              "creada": true
            }
            """.utf8
        )

        let respuesta = try JSONDecoder().decode(ActaProClient.RespuestaSesion.self, from: json)

        XCTAssertEqual(respuesta.session.state, .disconnected)
        XCTAssertEqual(respuesta.session.meetingId, "d86977dc-c777-4444-9abb-394f920f58a3")
        XCTAssertNil(respuesta.session.deviceModel)
        XCTAssertNil(respuesta.session.failureReason)
        XCTAssertEqual(respuesta.creada, true)
    }

    /// Un reintento devuelve `creada: false` y la misma sesión. Que el cliente
    /// lo distinga importa: si lo tratara como una sesión nueva, pediría otra
    /// vez el destino del audio y subiría dos veces.
    func testDistingueUnReintentoDeUnaSesionNueva() throws {
        let json = Data(
            """
            {
              "session": {
                "id": "8e69ceef-cdd4-4cab-a5ad-ffd2b7aa9461",
                "meeting_id": "d86977dc-c777-4444-9abb-394f920f58a3",
                "state": "transferring",
                "device_model": "Plaud NotePin S",
                "failure_reason": null
              },
              "creada": false
            }
            """.utf8
        )

        let respuesta = try JSONDecoder().decode(ActaProClient.RespuestaSesion.self, from: json)
        XCTAssertEqual(respuesta.creada, false)
        XCTAssertEqual(respuesta.session.deviceModel, "Plaud NotePin S")
        XCTAssertEqual(respuesta.session.state, .transferring)
    }

    func testDecodificaElDestinoDeAudio() throws {
        let json = Data(
            """
            {
              "path": "inst/reunion/captura/sesion",
              "token": "un-token-de-un-solo-uso",
              "bucket": "acta-audio-recovery"
            }
            """.utf8
        )

        let destino = try JSONDecoder().decode(ActaProClient.DestinoDeAudio.self, from: json)
        XCTAssertEqual(destino.bucket, "acta-audio-recovery")
        XCTAssertFalse(destino.path.hasPrefix("/"), "la ruta del objeto no lleva barra inicial")
    }

    /// Falta `creada`, que el servidor omite en algunas respuestas. Tiene que
    /// decodificar igualmente: declararlo obligatorio haría fallar una respuesta
    /// perfectamente válida.
    func testCreadaEsOpcional() throws {
        let json = Data(
            """
            {"session":{"id":"a","meeting_id":"b","state":"failed","device_model":null,
             "failure_reason":"Cancelada por la persona que la abrió."}}
            """.utf8
        )

        let respuesta = try JSONDecoder().decode(ActaProClient.RespuestaSesion.self, from: json)
        XCTAssertNil(respuesta.creada)
        XCTAssertEqual(respuesta.session.failureReason, "Cancelada por la persona que la abrió.")
    }

    // MARK: - Manejo de errores

    /// El mensaje del servidor se conserva tal cual. Es lo que explica **cuál**
    /// de los bloqueos impide vincular el dispositivo, y sustituirlo por un
    /// texto propio obligaría a quien lo lea a adivinarlo.
    func testElErrorConservaElEstadoYElMensajeDelServidor() {
        let error = ActaProClient.ErrorDeCaptura.rechazado(
            estado: 409,
            mensaje: "El prefijo 880 no aparece en la tabla de modelos soportados de PLAUD."
        )

        guard case let .rechazado(estado, mensaje) = error else {
            return XCTFail("no es un rechazo")
        }
        XCTAssertEqual(estado, 409)
        XCTAssertTrue(mensaje.contains("880"))
    }

    func testUnaRespuestaIlegibleEsUnCasoAparte() {
        // Se distingue de un rechazo a propósito: un cuerpo que no se entiende
        // no es lo mismo que una operación que el servidor no permite, y la
        // pantalla no debe decir lo segundo cuando pasa lo primero.
        let error = ActaProClient.ErrorDeCaptura.respuestaIlegible
        if case .rechazado = error { XCTFail("no deberia ser un rechazo") }
    }

    func testUnJsonQueNoEncajaNoSeDecodifica() {
        let json = Data(#"{"resultado":"ok","frases":[]}"#.utf8)
        XCTAssertThrowsError(
            try JSONDecoder().decode(ActaProClient.RespuestaSesion.self, from: json)
        )
    }
}
