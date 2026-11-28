import XCTest

@testable import ActaProConnect

/// Los ocho estados de la captura, comprobados en el lado de Swift.
///
/// La misma matriz está escrita en `src/lib/capture/state.ts` y en el disparador
/// `protect_capture_state` de Postgres. La autoridad es la base; esto es la
/// tercera copia, y existe para que una divergencia se note aquí en lugar de
/// notarse con el aparato delante.
///
/// `tests/unit/connect-contract.test.ts`, del lado de TypeScript, comprueba que
/// los **nombres** coincidan leyendo este archivo fuente. Lo que se comprueba
/// aquí es la **lógica**: qué transición se admite y cuál no.
final class CaptureStateTests: XCTestCase {

    func testSonOchoEstados() {
        XCTAssertEqual(CaptureState.allCases.count, 8)
    }

    /// Los valores crudos viajan por HTTP y los compara Postgres. Cambiar uno
    /// por quedar mejor en Swift rompería el contrato en silencio, así que se
    /// fijan aquí uno por uno.
    func testLosValoresCrudosSonLosDelServidor() {
        XCTAssertEqual(CaptureState.disconnected.rawValue, "disconnected")
        XCTAssertEqual(CaptureState.connecting.rawValue, "connecting")
        XCTAssertEqual(CaptureState.connected.rawValue, "connected")
        XCTAssertEqual(CaptureState.recording.rawValue, "recording")
        XCTAssertEqual(CaptureState.transferring.rawValue, "transferring")
        XCTAssertEqual(CaptureState.transcribing.rawValue, "transcribing")
        XCTAssertEqual(CaptureState.completed.rawValue, "completed")
        XCTAssertEqual(CaptureState.failed.rawValue, "failed")
    }

    func testElCaminoNormalEsCompleto() {
        let camino: [CaptureState] = [
            .disconnected, .connecting, .connected, .recording,
            .transferring, .transcribing, .completed,
        ]
        for i in 0..<(camino.count - 1) {
            XCTAssertTrue(
                camino[i].siguientes.contains(camino[i + 1]),
                "no se admite \(camino[i].rawValue) -> \(camino[i + 1].rawValue)"
            )
        }
    }

    func testNoDejaSaltarsePasos() {
        // Saltar de conectado a transcribiendo significaría que hay audio que
        // nadie grabó ni transfirió.
        XCTAssertFalse(CaptureState.connected.siguientes.contains(.transcribing))
        XCTAssertFalse(CaptureState.connected.siguientes.contains(.completed))
        XCTAssertFalse(CaptureState.disconnected.siguientes.contains(.recording))
        XCTAssertFalse(CaptureState.recording.siguientes.contains(.completed))
    }

    func testNoSeVuelveAtrasDesdeLaGrabacion() {
        // Hubo una reunión y hay material: retroceder en silencio lo perdería.
        XCTAssertFalse(CaptureState.recording.siguientes.contains(.connected))
        XCTAssertFalse(CaptureState.transferring.siguientes.contains(.recording))
    }

    func testSePuedeCaerAFailedDesdeCualquierPuntoVivo() {
        for estado in CaptureState.allCases where estado != .completed && estado != .failed {
            XCTAssertTrue(
                estado.siguientes.contains(.failed),
                "\(estado.rawValue) no admite caer a failed"
            )
        }
    }

    func testTrasUnFalloSeReintentaDesdeElPrincipio() {
        XCTAssertTrue(CaptureState.failed.siguientes.contains(.connecting))
        // Reintentar la transferencia sin volver a conectar es lo que deja
        // sesiones colgadas para siempre.
        XCTAssertFalse(CaptureState.failed.siguientes.contains(.transferring))
        XCTAssertFalse(CaptureState.failed.siguientes.contains(.transcribing))
    }

    func testSoloCompletedEsTerminal() {
        XCTAssertTrue(CaptureState.completed.esTerminal)
        XCTAssertFalse(CaptureState.failed.esTerminal)
        for estado in CaptureState.allCases where estado != .completed {
            XCTAssertFalse(estado.esTerminal, "\(estado.rawValue) no deberia ser terminal")
        }
    }

    /// Las etiquetas se enseñan en pantalla, así que ninguna puede quedar vacía
    /// ni repetirse: dos estados con el mismo texto serían indistinguibles para
    /// quien los lea.
    func testCadaEstadoTieneUnaEtiquetaPropia() {
        let etiquetas = CaptureState.allCases.map(\.etiqueta)
        XCTAssertFalse(etiquetas.contains(where: \.isEmpty))
        XCTAssertEqual(Set(etiquetas).count, etiquetas.count)
    }

    func testSeDecodificaDesdeElJsonDelServidor() throws {
        struct Envoltorio: Codable { let state: CaptureState }
        let json = Data(#"{"state":"transferring"}"#.utf8)

        XCTAssertEqual(try JSONDecoder().decode(Envoltorio.self, from: json).state, .transferring)

        // Un estado que el servidor no usaría tiene que fallar, no caer en uno
        // por defecto: un estado inventado que se acepta se propaga en silencio.
        let inventado = Data(#"{"state":"pausado"}"#.utf8)
        XCTAssertThrowsError(try JSONDecoder().decode(Envoltorio.self, from: inventado))
    }
}
