import AVFoundation
import Observation

/// One spoken conversation: listens, asks Claude, speaks the reply, and stops when the user talks over it.
@MainActor @Observable final class Conversation {
    enum State { case off, loading, listening, hearing, thinking, speaking }
    struct Turn: Identifiable {
        let id = UUID()
        var said: String
        var reply = ""
        var interrupted = false
        /// From the user's last word: until the turn was sent to Claude, until the first sentence, until the first sound.
        var sent: Duration?, sentence: Duration?, sound: Duration?
    }

    private(set) var state = State.off
    private(set) var turns: [Turn] = []
    private(set) var problem: String?
    var muted = false { didSet { if muted != oldValue { muteChanged() } } }
    var effort = "medium" { didSet { if effort != oldValue, state != .off { restartBrain() } } }
    var pause = 0.5 { didSet { let pause = pause; Task { await ears.setPause(pause) } } }

    private let ears = Ears()
    private let brain = Brain()
    private let mouth = Mouth()
    private let sound = Sound()
    private var answering: Task<Void, Never>?
    private var listening: Task<Void, Never>?

    /// The middle value, so one slow turn doesn't hide what's typical.
    var typical: Duration? {
        let times = turns.compactMap(\.sound).sorted()
        return times.isEmpty ? nil : times[times.count / 2]
    }

    /// Listens to the microphone, or to a recording when measuring, which also stays silent.
    func start(recording: AsyncStream<[Float]>? = nil) async {
        guard state == .off else { return }
        state = .loading
        problem = nil
        do {
            if recording == nil, await !AVCaptureDevice.requestAccess(for: .audio) {
                throw Problem("The microphone is off for this app. Turn it on in System Settings, under Privacy & Security, then Microphone.")
            }
            async let hearing: Void = ears.load()
            async let voice: Void = mouth.load()
            async let room: Void = sound.load()
            _ = try await (hearing, voice, room)
            try startBrain()
            sound.onRevive = { [mouth] in mouth.resume() }
            sound.onFailure = { [weak self] in self?.fail($0) }
            let audio = try sound.start(recording: recording, attaching: mouth.attach)
            state = .listening
            if muted { sound.closeMicrophone() }
            listening = Task {
                for await heard in audio {
                    if muted { continue }
                    do { for event in try await ears.hear(heard.samples, overReply: heard.overReply) { handle(event) } } catch { fail(error) }
                }
            }
        } catch { fail(error) }
    }

    func stop() {
        listening?.cancel()
        interrupt()
        sound.stop()
        brain.quit()
        Task { await ears.reset() }
        state = .off
    }

    private func startBrain() throws {
        brain.onExit = { [weak self] in self?.fail(Problem("Claude stopped unexpectedly.")) }
        try brain.start(model: "claude-opus-5-6", effort: effort)
    }

    private func restartBrain() {
        interrupt()
        brain.quit()
        do { try startBrain() } catch { fail(error) }
    }

    private func fail(_ error: Error) {
        guard state != .off else { return }
        stop()
        problem = error.localizedDescription
    }

    private func muteChanged() {
        Task { await ears.reset() }
        if state == .hearing { state = .listening }
        guard state != .off, state != .loading else { return }
        if muted { return sound.closeMicrophone() }
        do { try sound.openMicrophone() } catch { fail(error) }
    }

    private func handle(_ event: Ears.Event) {
        switch event {
        case .started:
            interrupt()
            state = .hearing
        case .finished(let words, let stoppedAt):
            state = .listening
            answer(words, stoppedAt)
        }
    }

    private func interrupt() {
        guard let answering else { return }
        answering.cancel()
        self.answering = nil
        brain.stop()
        mouth.stop()
        if let last = turns.indices.last { turns[last].interrupted = true }
        if state == .thinking || state == .speaking { state = .listening }
    }

    private func answer(_ words: String, _ stoppedAt: ContinuousClock.Instant) {
        var words = words
        // If they spoke again before hearing anything, they were still going. A cough adds nothing, but still needs the answer it cut off.
        if let last = turns.last, last.interrupted, last.sound == nil {
            turns.removeLast()
            words = last.said + (words.isEmpty ? "" : " " + words)
        }
        guard !words.isEmpty else { return }
        state = .thinking
        turns.append(Turn(said: words, sent: .now - stoppedAt))
        let index = turns.count - 1
        let text = brain.ask(words)
        let (sentences, queue) = AsyncStream.makeStream(of: String.self)
        answering = Task {
            @MainActor func ready(_ sentence: String) {
                if turns[index].sentence == nil { turns[index].sentence = .now - stoppedAt }
                queue.yield(sentence)
            }
            let reading = Task {
                var splitter = Sentences()
                for await part in text {
                    turns[index].reply += part
                    for sentence in splitter.add(part) { ready(sentence) }
                }
                if let rest = splitter.finish() { ready(rest) }
                queue.finish()
            }
            do {
                try await mouth.speak(sentences) {
                    self.turns[index].sound = .now - stoppedAt
                    self.state = .speaking
                }
            } catch is CancellationError {} catch { if !Task.isCancelled { fail(error) } }
            guard !Task.isCancelled else { return reading.cancel() }
            answering = nil
            state = .listening
        }
    }
}

struct Problem: LocalizedError {
    let errorDescription: String?
    init(_ text: String) { errorDescription = text }
}
