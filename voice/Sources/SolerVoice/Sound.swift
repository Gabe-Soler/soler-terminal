import AVFoundation
import FluidAudio

/// The microphone as 16 kHz mono, and the speakers. They're separate engines, so the microphone can be
/// closed, which also puts out macOS's orange dot, while a reply is still being spoken.
@MainActor final class Sound {
    private var speakers: AVAudioEngine?
    private var microphone: AVAudioEngine?
    private var samples: AsyncStream<[Float]>.Continuation?

    /// Whether everything that was started still is. A change of headphones stops it.
    var isRunning: Bool { speakers?.isRunning == true && microphone?.isRunning != false }

    func start(recording: AsyncStream<[Float]>?, attaching attach: (AVAudioEngine) -> Void) throws -> AsyncStream<[Float]> {
        stop()
        let speakers = AVAudioEngine()
        attach(speakers)
        if recording != nil { speakers.mainMixerNode.outputVolume = 0 }
        speakers.prepare()
        try speakers.start()
        self.speakers = speakers
        if let recording { return recording }
        let (stream, continuation) = AsyncStream.makeStream(of: [Float].self)
        samples = continuation
        try openMicrophone()
        return stream
    }

    /// Does nothing when a recording is standing in for it.
    func openMicrophone() throws {
        guard let samples, microphone == nil else { return }
        let engine = AVAudioEngine()
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else { throw Problem("No microphone was found.") }
        input.installTap(onBus: 0, bufferSize: AVAudioFrameCount(format.sampleRate / 20), format: format, block: Self.tap(samples))
        engine.prepare()
        try engine.start()
        microphone = engine
    }

    func closeMicrophone() {
        microphone?.inputNode.removeTap(onBus: 0)
        microphone?.stop()
        microphone = nil
    }

    /// Made outside the main actor, because Core Audio calls it on its own thread.
    nonisolated private static func tap(_ out: AsyncStream<[Float]>.Continuation) -> AVAudioNodeTapBlock {
        let converter = AudioConverter()
        return { buffer, _ in
            if let samples = try? converter.resampleBuffer(buffer) { out.yield(samples) }
        }
    }

    func stop() {
        closeMicrophone()
        speakers?.stop()
        speakers = nil
        samples?.finish()
        samples = nil
    }
}
