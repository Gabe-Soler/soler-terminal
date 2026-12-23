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
        turn = nil; said = nil; loudest = 0; quiet = 0; loud = 0
    }

    func hear(_ samples: [Float]) async throws -> [Event] {
        guard !samples.isEmpty else { return [] }
        var events: [Event] = []
        if turn != nil {
            turn! += samples
            noteQuiet(samples)
        } else {
            before = (before + samples).suffix(Self.rate / 2)
        }
        unchecked += samples
        while unchecked.count >= VadManager.chunkSize, let speech, let state = speechState {
            let result = try await speech.processStreamingChunk(Array(unchecked.prefix(VadManager.chunkSize)), state: state)
            unchecked.removeFirst(VadManager.chunkSize)
            speechState = result.state
            if turn == nil, result.probability > 0.6 {
                turn = before
                before = []
                noteQuiet(turn!)
                events.append(.started)
            }
        }
        guard let turn, seconds(quiet) >= pause else { return events }
        if said == nil { said = try await words.transcribe(turn).trimmingCharacters(in: .whitespacesAndNewlines) }
        if let said, Self.soundsFinished(said) || seconds(quiet) >= patience {
            events.append(.finished(said, stoppedAt: .now - .seconds(seconds(quiet))))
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

    /// Measures silence in 20 ms steps, against how loud this turn has been.
    private func noteQuiet(_ samples: [Float]) {
        for start in stride(from: 0, to: samples.count, by: Self.rate / 50) {
            let step = samples[start..<min(start + Self.rate / 50, samples.count)]
            let loudness = (step.reduce(0) { $0 + $1 * $1 } / Float(step.count)).squareRoot()
            loudest = max(loudest, loudness)
            loud = loudness < loudest * 0.08 ? 0 : loud + step.count
            quiet += step.count
            // A click or the tail of a word isn't talking again.
            guard loud >= Self.rate * 60 / 1000 else { continue }
            quiet = 0
            said = nil
        }
    }
}
