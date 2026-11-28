import Foundation

/// Los estados de una captura, tal como los define ACTA PRO.
///
/// Esta enumeración está escrita dos veces más: en `src/lib/capture/state.ts` y
/// en el disparador `protect_capture_state` de Postgres. La duplicación es
/// deliberada y la autoridad es la base: si esta copia se desviara, el servidor
/// rechazaría la transición y la aplicación se enteraría de golpe.
///
/// `tests/unit/connect-contract.test.ts` comprueba que los ocho nombres de aquí
/// y los del servidor siguen siendo los mismos. Es la única parte de esta
/// carpeta que se puede verificar sin el SDK ni un Mac, y por eso existe.
///
/// **Los valores crudos no se tocan.** Viajan por HTTP y los compara Postgres;
/// cambiar uno por quedar mejor en Swift rompería el contrato en silencio.
enum CaptureState: String, Codable, CaseIterable {
    case disconnected
    case connecting
    case connected
    case recording
    case transferring
    case transcribing
    case completed
    case failed

    /// A dónde se puede ir desde aquí.
    ///
    /// Sirve para que la interfaz no ofrezca un botón que el servidor va a
    /// rechazar, no para decidir nada: la decisión es del servidor.
    var siguientes: [CaptureState] {
        switch self {
        case .disconnected: return [.connecting, .failed]
        case .connecting: return [.connected, .disconnected, .failed]
        case .connected: return [.recording, .disconnected, .failed]
        // No se vuelve atrás desde la grabación: hay audio de una reunión que
        // ya ocurrió y descartarlo en silencio sería perderlo.
        case .recording: return [.transferring, .failed]
        case .transferring: return [.transcribing, .failed]
        case .transcribing: return [.completed, .failed]
        case .completed: return []
        // Un fallo se reintenta desde el principio, no por el medio.
        case .failed: return [.connecting, .disconnected]
        }
    }

    var esTerminal: Bool { siguientes.isEmpty }

    /// Texto para la pantalla. En español de Ecuador, como el resto del producto.
    var etiqueta: String {
        switch self {
        case .disconnected: return "Sin conectar"
        case .connecting: return "Conectando…"
        case .connected: return "Dispositivo conectado"
        case .recording: return "Grabando"
        case .transferring: return "Transfiriendo el audio"
        case .transcribing: return "Transcribiendo"
        case .completed: return "Transcripción guardada"
        case .failed: return "La captura falló"
        }
    }
}
