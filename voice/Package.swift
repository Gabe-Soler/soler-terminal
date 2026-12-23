// swift-tools-version: 6.2
import PackageDescription

// Command Mode's voice: a helper the chat server runs, and a standalone app for trying and timing it.
let package = Package(
    name: "SolerVoice",
    platforms: [.macOS(.v14)],
    dependencies: [.package(path: ".deps/FluidAudio", traits: ["TTS"])],
    targets: [
        .executableTarget(name: "SolerVoice", dependencies: [.product(name: "FluidAudio", package: "FluidAudio")]),
        .testTarget(name: "SolerVoiceTests", dependencies: ["SolerVoice"]),
    ]
)
