import FluidAudio
import Foundation
@testable import SolerVoice

/// Pretend rooms, made from computer voices and noise.
actor Room {
    static let shared = Room()
    static let models = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appending(path: "FluidAudio/Models")
    static let hasModels = ["localvqe-coreml", "parakeet-unified-en-0.6b", "silero-vad-coreml"].allSatisfy { FileManager.default.fileExists(atPath: models.appending(path: $0).path) }
    private var voice: PocketTtsManager?
    private var listener: Ears?

    /// Speech at 16 kHz, with its louder parts at the given level.
    func say(_ text: String, voice name: String, decibels: Float) async throws -> [Float] {
        if voice == nil { voice = PocketTtsManager(); try await voice!.initialize() }
        let file = FileManager.default.temporaryDirectory.appending(path: "\(UUID().uuidString).wav")
        defer { try? FileManager.default.removeItem(at: file) }
        try await voice!.synthesize(text: text, voice: name).write(to: file)
        let samples = try AudioConverter().resampleAudioFile(file)
        let gain = Self.amplitude(decibels) / Self.level(samples)
        return samples.map { $0 * gain }
    }

    func ears() async throws -> Ears {
        if listener == nil { listener = Ears(); try await listener!.load() }
        await listener!.reset()
        return listener!
    }

    static func amplitude(_ decibels: Float) -> Float { pow(10, decibels / 20) }

    static func level(_ samples: [Float]) -> Float {
        let steps = stride(from: 0, to: samples.count - 320, by: 320).map { start in
            (samples[start..<start + 320].reduce(0) { $0 + $1 * $1 } / 320).squareRoot()
        }.sorted()
        return steps[steps.count * 8 / 10]
    }

    static func mix(_ speech: [Float], at start: Double, seconds: Double, background: Float) -> [Float] {
        let noise = amplitude(background) * 1.732
        var audio = (0..<Int(seconds * 16_000)).map { _ in Float.random(in: -1...1) * noise }
        for i in speech.indices where Int(start * 16_000) + i < audio.count { audio[Int(start * 16_000) + i] += speech[i] }
        return audio
    }

    static func steps(_ audio: [Float]) -> [[Float]] { stride(from: 0, to: audio.count, by: 800).map { Array(audio[$0..<min($0 + 800, audio.count)]) } }
}

extension Room {
    /// Sound going from the speakers to the microphone directly and off the walls.
    static func reflections(decibels: Float) -> [(delay: Int, gain: Float)] {
        let gain = amplitude(decibels)
        return [(500, gain)] + (0..<40).map { _ in
            let delay = Int.random(in: 40...3200)
            return (500 + delay, gain * Float.random(in: -0.4...0.4) * exp(-Float(delay) / 900))
        }
    }
}
