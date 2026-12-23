import AVFoundation
import FluidAudio

/// Command Mode's ears and mouth. The chat server runs it and does the thinking: this reports what the user
/// said and speaks the text it's sent, as one JSON object per line in each direction.
///
/// In: `{"op":"reply"}` starts a reply, then `text` (with `"text"`), `flush` where it pauses, and `end`.
/// `stop` ends the speech, and `mute` (with `"on"`) closes the microphone.
/// Out: `{"state":"loading|listening|hearing|speaking"}`, `{"said":"…"}` and `{"problem":"…"}`.
@MainActor final class Helper {
    private struct Command: Decodable { let op: String; var text: String?; var on: Bool? }

    private let ears = Ears()
    private let mouth = Mouth()
    private let sound = Sound()
    private var muted = false
    private var ready = false
    private var hearing = false
    private var overReply = false
    private var spoken = ""
    private var listening: Task<Void, Never>?
    private var speaking: Task<Void, Never>?
    private var splitter: Sentences?
    private var sentences: AsyncStream<String>.Continuation?
    private var shown = ""

    func run(recording: URL?) async {
        // The server closing the pipe, or dying, turns the microphone off.
        let commands = Task {
            do {
                for try await line in FileHandle.standardInput.bytes.lines {
                    if let command = try? JSONDecoder().decode(Command.self, from: Data(line.utf8)) { handle(command) }
                }
            } catch {}
            exit(0)
        }
        showState()
        do {
            if recording == nil, await !AVCaptureDevice.requestAccess(for: .audio) {
                throw Problem("Soler can't use the microphone. Turn it on in System Settings, under Privacy & Security, then Microphone.")
            }
            async let hearing: Void = ears.load()
            async let voice: Void = mouth.load()
            async let room: Void = sound.load()
            _ = try await (hearing, voice, room)
            try listen(recording: recording.map(Self.play))
            ready = true
            showState()
            // Headphones going on or off stops the engine, so it's started again on the new device.
            for await _ in NotificationCenter.default.notifications(named: .AVAudioEngineConfigurationChange).map({ _ in () }) {
                guard recording == nil, !sound.isRunning else { continue }
                stopSpeaking()
                self.hearing = false
                await ears.reset()
                try listen(recording: nil)
                showState()
            }
        } catch { fail(error) }
        await commands.value
    }

    private func listen(recording: AsyncStream<[Float]>?) throws {
        listening?.cancel()
        let audio = try sound.start(recording: recording, attaching: mouth.attach)
        applyMute()
        listening = Task {
            for await heard in audio {
                if Task.isCancelled { return }
                if muted { continue }
                do { for event in try await ears.hear(heard.samples, overReply: heard.overReply) where !muted { handle(event) } } catch { fail(error) }
            }
        }
    }

    private func applyMute() {
        if muted { return sound.closeMicrophone() }
        do { try sound.openMicrophone() } catch { fail(error) }
    }

    private func handle(_ event: Ears.Event) {
        switch event {
        case .started:
            hearing = true
            overReply = mouth.playing
            mouth.hold()
        case .finished(let words, _):
            hearing = false
            if words.isEmpty || (overReply && Echo.isRepeat(words, of: spoken)) {
                // Only a cough, or the reply itself, so it carries on.
                mouth.release()
            } else {
                stopSpeaking()
                send(["said": words])
            }
        }
        showState()
    }

    private func handle(_ command: Command) {
        switch command.op {
        case "reply":
            stopSpeaking()
            splitter = Sentences()
            spoken = ""
        case "text":
            for sentence in splitter?.add(command.text ?? "") ?? [] { speak(sentence) }
        case "flush":
            if let sentence = splitter?.finish() { speak(sentence) }
        case "end":
            if let sentence = splitter?.finish() { speak(sentence) }
            splitter = nil
            sentences?.finish()
            sentences = nil
        case "stop":
            stopSpeaking()
        case "mute":
            muted = command.on ?? false
            hearing = false
            mouth.release()
            Task { await ears.reset() }
            applyMute()
        default: break
        }
        showState()
    }

    private func speak(_ sentence: String) {
        spoken += sentence + " "
        if let sentences { sentences.yield(sentence); return }
        let (stream, continuation) = AsyncStream.makeStream(of: String.self)
        sentences = continuation
        continuation.yield(sentence)
        speaking = Task {
            do { try await mouth.speak(stream) {} } catch is CancellationError {} catch { if !Task.isCancelled { fail(error) } }
            guard !Task.isCancelled else { return }
            speaking = nil
            showState()
        }
    }

    private func stopSpeaking() {
        splitter = nil
        sentences?.finish()
        sentences = nil
        speaking?.cancel()
        speaking = nil
        mouth.stop()
    }

    private func showState() {
        let state = !ready ? "loading" : hearing ? "hearing" : speaking != nil ? "speaking" : "listening"
        guard state != shown else { return }
        shown = state
        send(["state": state])
    }

    private func fail(_ error: Error) {
        send(["problem": error.localizedDescription])
        exit(1)
    }

    private func send(_ message: [String: String]) {
        guard let line = try? JSONEncoder().encode(message) else { return }
        try? FileHandle.standardOutput.write(contentsOf: line + Data("\n".utf8))
    }

    /// A recording in place of the microphone, in real time and then silence, for testing. The voice makes no sound.
    private static func play(_ file: URL) -> AsyncStream<[Float]> {
        AsyncStream { out in
            let task = Task.detached {
                var speech = (try? AudioConverter().resampleAudioFile(file)) ?? []
                var next = ContinuousClock.now
                while !Task.isCancelled {
                    var samples = (0..<800).map { _ in Float.random(in: -0.0008...0.0008) }
                    for i in 0..<min(800, speech.count) { samples[i] += speech[i] }
                    speech.removeFirst(min(800, speech.count))
                    out.yield(samples)
                    next += .milliseconds(50)
                    try? await Task.sleep(until: next)
                }
            }
            out.onTermination = { _ in task.cancel() }
        }
    }
}
