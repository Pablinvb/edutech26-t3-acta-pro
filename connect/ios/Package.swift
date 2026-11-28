// swift-tools-version:5.9
import PackageDescription

/// Paquete mínimo para **poder compilar** lo que hay de ACTA PRO Connect.
///
/// No es la aplicación. Es la parte que no depende del SDK de PLAUD —los
/// estados, el cliente HTTP de ACTA PRO y el protocolo del dispositivo— aislada
/// en una biblioteca para que una máquina con Swift pueda comprobar que
/// compila.
///
/// ## Por qué esto importa
///
/// Hasta ahora, de esta carpeta no se podía afirmar nada más que «se escribió
/// contra la documentación y se revisó a mano». Eso no es evidencia. Con este
/// paquete y el flujo de trabajo de `.github/workflows/connect-ios.yml`, un
/// corredor de macOS ejecuta `swift build` y el resultado es verificable por
/// cualquiera que mire la pestaña de acciones del repositorio.
///
/// Lo que **sigue sin** poder comprobarse es todo lo que toca el SDK, porque
/// sus binarios son propietarios y no se pueden descargar sin ser socio. De ahí
/// que `DeviceBridge` sea un protocolo sin implementación: si estuviera
/// implementado a ciegas, este paquete no compilaría y el flujo de trabajo
/// mentiría en rojo en lugar de decir la verdad en verde.
///
/// La plataforma mínima no es arbitraria: `URLSession.data(for:)` con
/// `async/await` existe desde macOS 12 e iOS 15, y el SDK de PLAUD declara
/// iOS 14 como mínimo. Si algún día hiciera falta iOS 14, habría que volver al
/// API de los `completionHandler`.
let package = Package(
    name: "ActaProConnect",
    platforms: [.iOS(.v15), .macOS(.v12)],
    products: [
        .library(name: "ActaProConnect", targets: ["ActaProConnect"]),
    ],
    targets: [
        .target(name: "ActaProConnect", path: "ActaProConnect"),
        // Las pruebas comprueban lo que se puede comprobar sin SDK y sin
        // aparato: la máquina de estados, las rutas, la forma del JSON que
        // manda el servidor y que `DeviceBridge` se pueda implementar.
        //
        // El doble del dispositivo vive aquí, en el objetivo de pruebas, y no
        // en la biblioteca. Si estuviera allá acabaría usándose por accidente
        // desde la aplicación, y una pantalla enseñaría un aparato que no
        // existe.
        .testTarget(
            name: "ActaProConnectTests",
            dependencies: ["ActaProConnect"],
            path: "Tests/ActaProConnectTests"
        ),
    ]
)
