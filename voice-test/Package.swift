// swift-tools-version: 6.2
import PackageDescription

// A standalone app for trying Command Mode's voice before it goes into Soler.
let package = Package(
    name: "VoiceTest",
    platforms: [.macOS(.v14)],
    dependencies: [.package(path: ".deps/FluidAudio", traits: ["TTS"])],
    targets: [
        .executableTarget(name: "VoiceTest", dependencies: [.product(name: "FluidAudio", package: "FluidAudio")]),
        .testTarget(name: "VoiceTestTests", dependencies: ["VoiceTest"]),
    ]
)
