import Foundation
import XCTest

@testable import ActaProConnect

/// El protocolo `DeviceBridge`, comprobado con un doble.
///
/// ## Qué demuestra esto y qué no
///
/// **No demuestra que un PLAUD funcione.** No hay dispositivo, no hay SDK y no
/// se simula ninguna conexión con hardware: lo que hay aquí es un doble escrito
/// a mano que devuelve datos inventados, y se llama así para que nadie lo
/// confunda con otra cosa.
///
/// Lo que sí demuestra es que el protocolo **se puede implementar**: que sus
/// firmas encajan, que el flujo de búsqueda se consume como se espera y que los
/// tipos que viajan por él llevan lo que deben llevar. Eso no es poco: un
/// protocolo que nadie ha intentado conformar suele tener una firma imposible, y
/// se descubre el día que llega el SDK, que es el peor momento.
///
/// El doble vive **en el objetivo de pruebas**, no en la biblioteca. Si
/// estuviera en la biblioteca acabaría usándose por accidente desde la
/// aplicación.
final class DeviceBridgeTests: XCTestCase {

    /// Doble de pruebas. Devuelve datos inventados y no habla con nada.
    private final class DobleDeDispositivo: DeviceBridge {
        var emparejado: DispositivoDetectado?
        var grabando = false
        var transferido = false
        var fraccionesInformadas: [Double] = []

        /// Qué debe fallar, para poder ejercitar los caminos de error.
        enum Fallo: Error { case emparejamientoCancelado, transferenciaInterrumpida }
        var falloAlEmparejar: Fallo?
        var falloAlTransferir: Fallo?

        let detectados: [DispositivoDetectado]

        init(detectados: [DispositivoDetectado]) {
            self.detectados = detectados
        }

        func buscar() -> AsyncStream<DispositivoDetectado> {
            AsyncStream { continuacion in
                for dispositivo in detectados { continuacion.yield(dispositivo) }
                continuacion.finish()
            }
        }

        func emparejar(_ dispositivo: DispositivoDetectado) async throws {
            if let falloAlEmparejar { throw falloAlEmparejar }
            emparejado = dispositivo
        }

        func iniciarGrabacion() async throws { grabando = true }

        func detenerGrabacion() async throws -> GrabacionTerminada {
            grabando = false
            return GrabacionTerminada(
                identificador: "grabacion-ficticia-1",
                duracionSegundos: 1_500,
                bytesEstimados: 2_400_000
            )
        }

        func transferir(
            _ grabacion: GrabacionTerminada,
            progreso: @escaping (Double) -> Void
        ) async throws -> URL {
            if let falloAlTransferir { throw falloAlTransferir }
            for fraccion in [0.0, 0.5, 1.0] {
                fraccionesInformadas.append(fraccion)
                progreso(fraccion)
            }
            transferido = true
            return URL(fileURLWithPath: NSTemporaryDirectory())
                .appendingPathComponent("\(grabacion.identificador).wav")
        }
    }

    private func doble() -> DobleDeDispositivo {
        DobleDeDispositivo(detectados: [
            DispositivoDetectado(identificador: UUID(), nombre: "Aparato ficticio A", prefijoSerie: "882"),
            DispositivoDetectado(identificador: UUID(), nombre: "Aparato ficticio B", prefijoSerie: "880"),
        ])
    }

    func testElProtocoloSePuedeImplementar() async throws {
        // La prueba más barata y la que más vale: si una firma del protocolo
        // fuera imposible de conformar, esto no compilaría.
        let puente: DeviceBridge = doble()
        var encontrados: [DispositivoDetectado] = []
        for await dispositivo in puente.buscar() { encontrados.append(dispositivo) }

        XCTAssertEqual(encontrados.count, 2)
    }

    /// El prefijo es lo único que viaja del número de serie, y son tres dígitos.
    /// El número completo identifica un aparato concreto y el servidor no lo
    /// necesita para decidir si el modelo está soportado.
    func testSoloViajaElPrefijoDeTresDigitos() async {
        for await dispositivo in doble().buscar() {
            XCTAssertEqual(dispositivo.prefijoSerie.count, 3)
            XCTAssertTrue(dispositivo.prefijoSerie.allSatisfy(\.isNumber))
        }
    }

    func testElRecorridoCompletoDelPuente() async throws {
        let puente = doble()
        let dispositivo = DispositivoDetectado(
            identificador: UUID(), nombre: "Aparato ficticio A", prefijoSerie: "882"
        )

        try await puente.emparejar(dispositivo)
        XCTAssertEqual(puente.emparejado?.prefijoSerie, "882")

        try await puente.iniciarGrabacion()
        XCTAssertTrue(puente.grabando)

        let grabacion = try await puente.detenerGrabacion()
        XCTAssertFalse(puente.grabando)
        XCTAssertEqual(grabacion.duracionSegundos, 1_500)
        XCTAssertGreaterThan(grabacion.bytesEstimados, 0)

        var ultimaFraccion = -1.0
        let archivo = try await puente.transferir(grabacion) { fraccion in
            // El progreso tiene que avanzar: una barra que retrocede se lee como
            // que algo va mal cuando no va mal.
            XCTAssertGreaterThanOrEqual(fraccion, ultimaFraccion)
            ultimaFraccion = fraccion
        }

        XCTAssertTrue(puente.transferido)
        XCTAssertEqual(puente.fraccionesInformadas.last, 1.0)
        XCTAssertEqual(archivo.pathExtension, "wav")
    }

    func testElEmparejamientoPuedeFallarYSeNota() async {
        let puente = doble()
        puente.falloAlEmparejar = .emparejamientoCancelado
        let dispositivo = DispositivoDetectado(
            identificador: UUID(), nombre: "Aparato ficticio", prefijoSerie: "882"
        )

        do {
            try await puente.emparejar(dispositivo)
            XCTFail("el emparejamiento deberia haber fallado")
        } catch {
            XCTAssertNil(puente.emparejado, "no deberia quedar emparejado tras fallar")
        }
    }

    /// Una transferencia interrumpida **no** debe dejar la sesión como si el
    /// audio hubiera llegado. Aquí se comprueba del lado del puente; el servidor
    /// lo comprueba además cotejando los bytes subidos.
    func testUnaTransferenciaInterrumpidaNoDaElAudioPorLlegado() async throws {
        let puente = doble()
        let grabacion = try await puente.detenerGrabacion()
        puente.falloAlTransferir = .transferenciaInterrumpida

        do {
            _ = try await puente.transferir(grabacion) { _ in }
            XCTFail("la transferencia deberia haber fallado")
        } catch {
            XCTAssertFalse(puente.transferido)
            XCTAssertTrue(puente.fraccionesInformadas.isEmpty)
        }
    }

    /// El audio en vivo se declara **desconocido**, no disponible ni ausente. El
    /// README de la plantilla de PLAUD menciona un flujo de PCM mientras se
    /// graba, pero no dice cuándo se emite ni qué lo dispara, y la documentación
    /// de la API no lo recoge.
    func testElAudioEnVivoSigueSiendoDesconocido() {
        // Se comprueba con un `switch` exhaustivo y no con una igualdad: así, el
        // día que se añada un caso —por ejemplo `disponible`, tras probarlo con
        // el aparato— esto deja de compilar y obliga a revisar que la interfaz
        // no siga diciendo que PLAUD no transcribe en vivo.
        switch AudioEnVivo.desconocido {
        case .desconocido: break
        }
    }
}
