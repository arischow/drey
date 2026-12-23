// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "Drey",
    // The page's colours use light-dark(), which needs the WebKit that came with macOS 14.5.
    platforms: [.macOS("14.5")],
    targets: [
        .executableTarget(name: "Drey", dependencies: ["DreyKit"]),
        .target(name: "DreyKit"),
        .testTarget(name: "DreyTests", dependencies: ["DreyKit"]),
    ]
)
