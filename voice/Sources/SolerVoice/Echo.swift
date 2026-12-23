import FluidAudio
import Foundation

/// Takes the reply being played out of what the microphone hears, so it works without headphones.
actor Echo {
    static let folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appending(path: "FluidAudio/Models/localvqe-coreml")

    /// How long a reply can linger in the room.
    private static let tail = Ears.rate / 2
    private var remover: LocalVqeManager?
    private var stream: LocalVqeStream?
    /// The microphone's own sound, waiting for its cleaned version, and whether a reply was playing then.
    private var raw: [Float] = []
    private var playing: [Bool] = []
    private var sincePlayed = Int.max / 2
    private var level: Float = 0
    /// In samples: how much of this reply has been played. The remover needs a moment to adjust to the room.
    private var into = 0

    func load() throws {
        remover = try LocalVqeManager(config: LocalVqeConfig(variant: .v13, chunk: .realtime16ms), modelDirectory: Self.folder)
    }

    func reset() async throws {
        stream = try await remover?.makeStream()
        raw = []; playing = []; sincePlayed = Int.max / 2; level = 0; into = 0
    }

    /// Gives back as much cleaned sound as is ready, and whether a reply was playing during it.
    /// Outside a reply it's the microphone's own sound, because cleaning can swallow quiet words.
    func clean(_ microphone: [Float], reply: [Float]) async throws -> (samples: [Float], overReply: Bool) {
        if stream == nil { try await reset() }
        guard let stream else { return (microphone, false) }
        raw += microphone
        for sample in reply {
            sincePlayed = abs(sample) > 0.0003 ? 0 : sincePlayed + 1
            playing.append(sincePlayed < Self.tail)
        }
        let cleaned = try await stream.enhance(mic: microphone, reference: reply)
        guard !cleaned.isEmpty else { return ([], false) }
        var result = cleaned
        var overReply = false
        for start in stride(from: 0, to: cleaned.count, by: 160) {
            let range = start..<min(start + 160, cleaned.count)
            let heard = (raw[range].reduce(0) { $0 + $1 * $1 } / Float(range.count)).squareRoot()
            level = max(heard, level * 0.995)
            into = playing[start] ? into + range.count : 0
            let cover = max(level * (into < Ears.rate ? 0.2 : 0.07), 0.0009)
            for i in range {
                if playing[i] {
                    overReply = true
                    // Speech detection doesn't care how quiet a voice is, so what's left of the reply is covered with faint noise.
                    result[i] += Float.random(in: -1...1) * cover
                } else {
                    result[i] = raw[i]
                }
            }
        }
        raw.removeFirst(cleaned.count)
        playing.removeFirst(cleaned.count)
        return (result, overReply)
    }

    /// Whether what was heard is only the reply coming back, for whatever gets past the cleaning.
    static func isRepeat(_ said: String, of reply: String) -> Bool {
        let said = words(said), reply = words(reply)
        if said.allSatisfy({ ["uh", "um", "mm", "hmm", "mhm", "ah", "oh"].contains($0) }) { return true }
        guard said.count >= 3, !reply.isEmpty else { return false }
        // The most words it has in common with any stretch of the reply about as long.
        let width = said.count + 2
        for start in 0..<max(1, reply.count - said.count + 1) {
            let stretch = Array(reply[start..<min(start + width, reply.count)])
            if common(said, stretch) * 5 >= said.count * 4 { return true }
        }
        return false
    }

    private static func words(_ text: String) -> [String] {
        text.lowercased().split { !$0.isLetter && !$0.isNumber && $0 != "'" }.map(String.init)
    }

    /// The length of the longest run of words in the same order in both, allowing gaps.
    private static func common(_ a: [String], _ b: [String]) -> Int {
        var row = [Int](repeating: 0, count: b.count + 1)
        for x in a {
            var diagonal = 0
            for (j, y) in b.enumerated() {
                let above = row[j + 1]
                row[j + 1] = x == y ? diagonal + 1 : max(above, row[j])
                diagonal = above
            }
        }
        return row[b.count]
    }
}
