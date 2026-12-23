import FluidAudio
import Foundation

/// Works out from the microphone when the user starts talking, when they've finished, and what they said.
actor Ears {
    enum Event: Sendable {
        case started
        /// What they said, and when they stopped talking.
        case finished(String, stoppedAt: ContinuousClock.Instant)
    }

    static let rate = 16_000
    /// How long they have to be quiet once the sentence is complete.
    private var pause = 0.5
    /// How long before answering even if it isn't.
    private var patience: Double { max(1.5, pause * 2) }

    private var speech: VadManager?
    private var speechState: VadStreamState?
    private let words = UnifiedAsrManager()

    private var unchecked: [Float] = []
    /// Kept from just before speech was noticed, so the first word isn't cut off.
    private var before: [Float] = []
    private var turn: [Float]?
    /// What the turn says so far, once they've paused.
    private var said: String?
    private var loudest: Float = 0
    /// In samples: how long since they last spoke, and how long the current sound has lasted.
    private var quiet = 0
    private var loud = 0
    /// In samples: how long the speech detector has heard none. In a noisy room, loudness alone never shows a pause.
    private var noSpeech = 0
    private var speechLikely = false
    private var beganOverReply = false
    private var background: Float = 0

    func setPause(_ seconds: Double) { pause = seconds }

    func load() async throws {
        speech = try await VadManager()
        try await words.loadModels()
        // The first run is slow, so it's done before anyone is waiting.
        _ = try await words.transcribe([Float](repeating: 0, count: Self.rate))
        await reset()
    }

    func reset() async {
        speechState = await speech?.makeStreamState()
        unchecked = []; before = []
        endTurn()
    }

    private func endTurn() {
        turn = nil; said = nil; loudest = 0; quiet = 0; loud = 0; noSpeech = 0; speechLikely = false
    }

    /// While a reply is playing, it takes clearer speech to start a turn, since some of the reply may still get in.
    func hear(_ samples: [Float], overReply: Bool = false) async throws -> [Event] {
        guard !samples.isEmpty else { return [] }
        var events: [Event] = []
        if turn != nil {
            turn! += samples
            noteQuiet(samples)
        } else {
            before = (before + samples).suffix(Self.rate * 6 / 10)
            noteBackground(samples)
        }
        unchecked += samples
        while unchecked.count >= VadManager.chunkSize, let speech, let state = speechState {
            let result = try await speech.processStreamingChunk(Array(unchecked.prefix(VadManager.chunkSize)), state: state)
            unchecked.removeFirst(VadManager.chunkSize)
            speechState = result.state
            speechLikely = result.probability > 0.5
            if turn != nil {
                if result.probability < 0.35 { noSpeech += VadManager.chunkSize } else { noSpeech = 0 }
                // Still talking, only more quietly than before.
                if result.probability > 0.7, quiet >= VadManager.chunkSize { quiet = 0; said = nil }
            } else if result.probability > (overReply ? 0.65 : 0.5) {
                turn = before
                beganOverReply = overReply
                before = []
                noteQuiet(turn!)
                events.append(.started)
            }
        }
        // Quiet, and the detector agrees. Or the detector has been sure for longer, in a room that's never quiet.
        let silence = seconds(max(speechLikely ? 0 : quiet, noSpeech >= VadManager.chunkSize * 3 ? noSpeech : 0))
        guard let turn, silence >= pause else { return events }
        if said == nil {
            // A long silence at the end can make it miss a short answer.
            let end = max(0, Int(silence * Double(Self.rate)) - Self.rate * 6 / 10)
            said = try await words.transcribe(Array(turn.dropLast(end))).trimmingCharacters(in: .whitespacesAndNewlines)
        }
        // A reply stopped by a noise should pick up again quickly.
        if let said, Self.soundsFinished(said) || (said.isEmpty && beganOverReply) || silence >= patience {
            events.append(.finished(said, stoppedAt: .now - .seconds(silence)))
            endTurn()
        }
        return events
    }

    /// The transcriber only ends with a full stop or question mark when the sentence is complete, so a pause
    /// to think isn't taken for the end. The words are what they'd trail off on if it gets that wrong.
    static func soundsFinished(_ said: String) -> Bool {
        guard let end = said.last, ".?!".contains(end), !said.hasSuffix("...") else { return false }
        let last = said.dropLast().split(whereSeparator: { !$0.isLetter && $0 != "'" }).last?.lowercased() ?? ""
        return !["and", "but", "or", "so", "because", "the", "a", "an", "to", "of", "with", "um", "uh", "my"].contains(last)
    }

    private func seconds(_ samples: Int) -> Double { Double(samples) / Double(Self.rate) }

    /// Measures silence in 20 ms steps, against how loud this turn has been and how noisy the room is.
    private func noteQuiet(_ samples: [Float]) {
        for loudness in Self.loudness(samples) {
            loudest = max(loudest, loudness)
            loud = loudness < max(loudest * 0.08, background * 2) ? 0 : loud + Self.step
            quiet += Self.step
            // A click or the tail of a word isn't talking again.
            guard loud >= Self.rate * 60 / 1000 else { continue }
            quiet = 0
            // Noise can be this loud too, so what they said only changes if the detector hears speech.
            if noSpeech == 0 { said = nil }
        }
    }

    /// Follows the quietest recent sound: down at once, up slowly, so speech doesn't count as background.
    private func noteBackground(_ samples: [Float]) {
        for loudness in Self.loudness(samples) { background = min(loudness, max(background, 0.00001) * 1.02) }
    }

    private static let step = rate / 50

    private static func loudness(_ samples: [Float]) -> [Float] {
        stride(from: 0, to: samples.count, by: step).map { start in
            let part = samples[start..<min(start + step, samples.count)]
            return (part.reduce(0) { $0 + $1 * $1 } / Float(part.count)).squareRoot()
        }
    }
}
