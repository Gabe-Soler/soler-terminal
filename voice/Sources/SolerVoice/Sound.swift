import AVFoundation
import FluidAudio

/// The microphone as 16 kHz mono without the reply that's playing, and the speakers. They're separate
/// engines, so the microphone can be closed, which also puts out macOS's orange dot, during a reply.
@MainActor final class Sound {
    struct Heard: Sendable { let samples: [Float]; var overReply = false }
    private enum Part: Sendable { case microphone([Float], Double), reply([Float], Double) }

    private let echo = Echo()
    private var speakers: AVAudioEngine?
    private var microphone: AVAudioEngine?
    private var parts: AsyncStream<Part>.Continuation?

    private var watching: Task<Void, Never>?
    private var reviving: Task<Void, Never>?
    /// Called when the speakers are back after macOS stopped them, so a reply can pick up where it was.
    var onRevive: () -> Void = {}
    var onFailure: (Error) -> Void = { _ in }

    /// macOS stops audio when the devices change. That includes AirPods changing mode, which they do
    /// whenever a microphone opens or closes.
    private var isRunning: Bool { speakers?.isRunning != false && microphone?.isRunning != false }

    func load() async throws {
        guard FileManager.default.fileExists(atPath: Echo.folder.path) else {
            throw Problem("Voice needs an update. Run ./build.sh in the voice folder of your Soler checkout.")
        }
        try await echo.load()
    }

    func start(recording: AsyncStream<[Float]>?, attaching attach: (AVAudioEngine) -> Void) throws -> AsyncStream<Heard> {
        stop()
        // Set up first, because opening the microphone can stop the speakers straight away.
        let (changes, changed) = AsyncStream.makeStream(of: Void.self)
        let observer = NotificationCenter.default.addObserver(forName: .AVAudioEngineConfigurationChange, object: nil, queue: nil) { _ in changed.yield() }
        let token = Observer(observer)
        changed.onTermination = { _ in token.remove() }
        watching = Task { [weak self] in for await _ in changes { self?.revive() } }
        let speakers = AVAudioEngine()
        attach(speakers)
        let (heard, out) = AsyncStream.makeStream(of: Heard.self)
        if let recording {
            speakers.mainMixerNode.outputVolume = 0
            let task = Task {
                for await samples in recording { out.yield(Heard(samples: samples)) }
                out.finish()
            }
            out.onTermination = { _ in task.cancel() }
        } else {
            let (arriving, parts) = AsyncStream.makeStream(of: Part.self)
            self.parts = parts
            let mixer = speakers.mainMixerNode
            let format = mixer.outputFormat(forBus: 0)
            // A little early, because the sound can't reach the microphone before it's played.
            mixer.installTap(onBus: 0, bufferSize: AVAudioFrameCount(format.sampleRate / 20), format: nil, block: Self.tap { parts.yield(.reply($0, $1 - 0.03)) })
            Task { [echo] in
                try? await echo.reset()
                var pairing = Pairing()
                for await part in arriving {
                    switch part {
                    case .microphone(let samples, let time): pairing.addMicrophone(samples, at: time)
                    case .reply(let samples, let time): pairing.addReply(samples, at: time)
                    }
                    while let pair = pairing.ready() {
                        if let clean = try? await echo.clean(pair.microphone, reply: pair.reply) {
                            out.yield(Heard(samples: clean.samples, overReply: clean.overReply))
                        } else {
                            out.yield(Heard(samples: pair.microphone))
                        }
                    }
                }
                out.finish()
            }
        }
        speakers.prepare()
        try speakers.start()
        self.speakers = speakers
        if recording == nil { try openMicrophone() }
        return heard
    }

    /// Starts whatever has stopped, trying for a few seconds because a device can take a moment to be ready.
    func revive() {
        guard reviving == nil, !isRunning else { return }
        reviving = Task {
            defer { reviving = nil }
            var problem: Error?
            for _ in 0..<20 {
                if Task.isCancelled { return }
                do {
                    if microphone?.isRunning == false {
                        closeMicrophone()
                        try openMicrophone()
                    }
                    if let speakers, !speakers.isRunning {
                        speakers.prepare()
                        try speakers.start()
                        onRevive()
                    }
                    problem = nil
                } catch { problem = error }
                // A device that's still changing stops it again.
                do { try await Task.sleep(for: .milliseconds(250)) } catch { return }
                if isRunning { return }
            }
            if let problem { onFailure(problem) }
        }
    }

    /// Does nothing when a recording is standing in for it.
    func openMicrophone() throws {
        guard let parts, microphone == nil else { return }
        let engine = AVAudioEngine()
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else { throw Problem("No microphone was found.") }
        input.installTap(onBus: 0, bufferSize: AVAudioFrameCount(format.sampleRate / 20), format: format, block: Self.tap { parts.yield(.microphone($0, $1)) })
        engine.prepare()
        try engine.start()
        microphone = engine
        revive()
    }

    func closeMicrophone() {
        microphone?.inputNode.removeTap(onBus: 0)
        microphone?.stop()
        microphone = nil
        revive()
    }

    /// Made outside the main actor, because Core Audio calls it on its own thread. Times are in seconds.
    nonisolated private static func tap(_ send: @escaping @Sendable ([Float], Double) -> Void) -> AVAudioNodeTapBlock {
        let converter = AudioConverter()
        return { buffer, when in
            let time = AVAudioTime.seconds(forHostTime: when.isHostTimeValid ? when.hostTime : mach_absolute_time())
            if let samples = try? converter.resampleBuffer(buffer) { send(samples, time) }
        }
    }

    /// The token is only ever used to remove itself, which is safe from any thread.
    private struct Observer: @unchecked Sendable {
        let token: any NSObjectProtocol
        init(_ token: any NSObjectProtocol) { self.token = token }
        func remove() { NotificationCenter.default.removeObserver(token) }
    }

    func stop() {
        watching?.cancel()
        watching = nil
        reviving?.cancel()
        reviving = nil
        speakers?.mainMixerNode.removeTap(onBus: 0)
        speakers?.stop()
        speakers = nil
        closeMicrophone()
        parts?.finish()
        parts = nil
    }
}
