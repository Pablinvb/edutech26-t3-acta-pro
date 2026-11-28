import Foundation

/// La frontera con el dispositivo.
///
/// Todo lo que está por encima de este protocolo —los estados, el contrato con
/// ACTA PRO, los reintentos, la idempotencia— **no sabe que PLAUD existe**. Eso
/// es lo que permitirá traducir la aplicación a Kotlin casi literalmente el día
/// que haya versión de Android: lo único específico de cada plataforma es lo que
/// está por debajo de aquí.
///
/// ## No hay implementación, y es a propósito
///
/// La única implementación posible es `PlaudDeviceBridge`, contra
/// `PlaudBleSDK.framework`, que **no se puede descargar sin ser socio**.
/// Escribirla «a ciegas» contra una API que nadie ha leído parecería progreso y
/// no lo sería: habría que rehacerla entera el día que llegue el SDK de verdad,
/// y mientras tanto daría la impresión de que falta menos de lo que falta.
///
/// Tampoco se va a hablar con el aparato por otra vía. **No hay ingeniería
/// inversa del Bluetooth ni uso de protocolos no documentados.** Si el SDK
/// oficial no está disponible, la respuesta es esperarlo, no rodearlo.
protocol DeviceBridge {
    /// Dispositivos compatibles al alcance.
    ///
    /// Devuelve un flujo y no una lista porque los aparatos aparecen y
    /// desaparecen mientras se busca: una lista sería una foto desactualizada
    /// en el momento de leerla.
    func buscar() -> AsyncStream<DispositivoDetectado>

    /// Empareja. Lanza si el usuario lo cancela o el aparato no responde.
    func emparejar(_ dispositivo: DispositivoDetectado) async throws

    func iniciarGrabacion() async throws
    func detenerGrabacion() async throws -> GrabacionTerminada

    /// Trae a este teléfono el archivo que grabó el dispositivo.
    ///
    /// `progreso` se llama con la fracción transferida: una reunión de una hora
    /// puede tardar, y una pantalla sin progreso durante minutos se interpreta
    /// como que algo se colgó.
    func transferir(_ grabacion: GrabacionTerminada, progreso: @escaping (Double) -> Void) async throws -> URL
}

/// Un dispositivo visto durante la búsqueda.
struct DispositivoDetectado {
    let identificador: UUID
    let nombre: String

    /// Los **tres primeros dígitos** del número de serie. Nada más.
    ///
    /// El número completo identifica un aparato concreto y no hace falta para
    /// decidir si el modelo está soportado, así que no sale de este teléfono.
    /// El servidor solo recibe el prefijo.
    let prefijoSerie: String
}

struct GrabacionTerminada {
    let identificador: String
    let duracionSegundos: Double
    let bytesEstimados: Int
}

/// Lo que la documentación pública permite afirmar sobre audio en vivo.
///
/// El README de la plantilla de PLAUD menciona un flujo de PCM decodificado a
/// 16 kHz mono mientras se graba, pero **no dice cuándo se emite ni qué lo
/// dispara**, y la documentación de la API no lo recoge. Así que esta capacidad
/// se declara desconocida, no disponible ni ausente.
///
/// Mientras siga así, ACTA PRO ofrece PLAUD como captura **no en vivo**.
/// Cambiarlo exige comprobarlo con el aparato, no deducirlo de un README.
enum AudioEnVivo {
    case desconocido
}
