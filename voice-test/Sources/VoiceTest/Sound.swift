import AVFoundation
import FluidAudio

/// The microphone as 16 kHz mono, and the engine the voice plays through.
@MainActor final class Sound {
    private var engine: AVAudioEngine?
    private var samples: AsyncStream<[Float]>.Continuation?

    func start(recording: AsyncStream<[Float]>?, attaching attach: (AVAudioEngine) -> Void) throws -> AsyncStream<[Float]> {
        stop()
        let engine = AVAudioEngine()
        if let recording {
            attach(engine)
            engine.mainMixerNode.outputVolume = 0
            try engine.start()
            self.engine = engine
            return recording
        }
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else { throw Problem("No microphone was found.") }
        attach(engine)
        let (stream, continuation) = AsyncStream.makeStream(of: [Float].self)
        input.installTap(onBus: 0, bufferSize: AVAudioFrameCount(format.sampleRate / 20), format: format, block: Self.tap(continuation))
        engine.prepare()
        try engine.start()
        self.engine = engine
        samples = continuation
        return stream
    }

    /// Made outside the main actor, because Core Audio calls it on its own thread.
    nonisolated private static func tap(_ out: AsyncStream<[Float]>.Continuation) -> AVAudioNodeTapBlock {
        let converter = AudioConverter()
        return { buffer, _ in
            if let samples = try? converter.resampleBuffer(buffer) { out.yield(samples) }
        }
    }

    func stop() {
        if samples != nil { engine?.inputNode.removeTap(onBus: 0) }
        engine?.stop()
        engine = nil
        samples?.finish()
        samples = nil
    }
}
