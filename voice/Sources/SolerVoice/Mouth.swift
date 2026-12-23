import AVFoundation
import FluidAudio

/// Speaks sentences in order, starting on the first sound rather than the whole reply.
@MainActor final class Mouth {
    static let voice = "stuart_bell"
    private let models = PocketTtsManager(defaultVoice: voice)
    private let player = AVAudioPlayerNode()
    private let format = AVAudioFormat(standardFormatWithSampleRate: 24_000, channels: 1)!
    /// Made ahead of time, because loading the voice into a session takes a moment.
    private var next: Task<PocketTtsSession, Error>?
    private var speaking: Task<Void, Error>?
    private var held = false
    /// Whether a reply is being heard, or would be if it weren't on hold.
    private(set) var playing = false

    func load() async throws {
        try await models.initialize()
        prepare()
        _ = try await next?.value
    }

    func attach(to engine: AVAudioEngine) {
        player.engine?.detach(player)
        engine.attach(player)
        engine.connect(player, to: engine.mainMixerNode, format: format)
    }

    private func prepare() {
        next = Task { [models] in try await models.makeSession(voice: Self.voice) }
    }

    /// Speaks until the sentences run out and the last one has been heard.
    func speak(_ sentences: AsyncStream<String>, firstSound: @escaping @MainActor () -> Void) async throws {
        stop()
        if next == nil { prepare() }
        let session = try await next!.value
        prepare()
        let task = Task {
            let feeding = Task {
                for await sentence in sentences { session.enqueue(sentence) }
                session.finish()
            }
            defer { feeding.cancel() }
            try await withTaskCancellationHandler {
                var started = false
                for try await frame in session.frames {
                    try Task.checkCancellation()
                    play(frame.samples)
                    if !started { started = true; playing = true; if !held { player.play() }; firstSound() }
                }
                try Task.checkCancellation()
                if started { await heardAll() }
                try Task.checkCancellation()
                playing = false
            } onCancel: {
                Task { await session.cancel() }
            }
        }
        speaking = task
        try await task.value
    }

    func stop() {
        speaking?.cancel()
        speaking = nil
        playing = false
        held = false
        player.stop()
    }

    /// Goes quiet as soon as the user makes a sound, keeping its place in case it was only a cough.
    func hold() {
        held = true
        player.pause()
    }

    /// Carries on after the engine has been stopped and started.
    func resume() {
        if playing, !held { player.play() }
    }

    func release() {
        guard held else { return }
        held = false
        if playing { player.play() }
    }

    private func buffer(_ samples: [Float]) -> AVAudioPCMBuffer {
        let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(samples.count))!
        buffer.frameLength = buffer.frameCapacity
        samples.withUnsafeBufferPointer { buffer.floatChannelData![0].update(from: $0.baseAddress!, count: samples.count) }
        return buffer
    }

    private func play(_ samples: [Float]) {
        guard !samples.isEmpty else { return }
        player.scheduleBuffer(buffer(samples), completionHandler: nil)
    }

    private func heardAll() async {
        // Stopping the player also completes this, so an interruption never waits.
        _ = await player.scheduleBuffer(buffer([Float](repeating: 0, count: 240)), completionCallbackType: .dataPlayedBack)
    }
}
