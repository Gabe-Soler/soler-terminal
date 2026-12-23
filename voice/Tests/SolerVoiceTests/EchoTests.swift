import Foundation
import Testing
@testable import SolerVoice

@Test func recognisesItsOwnReply() {
    let reply = "Jupiter is the biggest, by a long way. It has more than twice the mass of all the other planets."
    #expect(Echo.isRepeat("more than twice the mass of all", of: reply))
    #expect(Echo.isRepeat("Has more than twice a mass of all the other planets.", of: reply))
    #expect(Echo.isRepeat("Uh.", of: reply))
    for said in ["Stop.", "Yes.", "Stop, tell me about Mars instead.", "Is it more than twice as far away?", "No, not the biggest one."] { #expect(!Echo.isRepeat(said, of: reply)) }
}

@Test func linesUpTheReplyWithTheMicrophone() {
    var pairing = Pairing()
    let reply = (0..<16_000).map { Float($0) }
    pairing.addMicrophone([Float](repeating: 0, count: 800), at: 10.1)
    #expect(pairing.ready() == nil, "waits for what was playing")
    // It arrives in uneven pieces, with clocks a few samples out.
    var at = 0
    for size in [1000, 1700, 900, 2400] { pairing.addReply(Array(reply[at..<at + size]), at: 10 + Double(at + 5) / 16_000); at += size }
    let first = pairing.ready()?.reply.first ?? -1
    #expect(abs(first - 1600) < 10)
    pairing.addMicrophone([Float](repeating: 0, count: 800), at: 10.1503)
    #expect(pairing.ready()?.reply.first == first + 800, "no skips between pieces")
    // With nothing playing, it doesn't wait for ever.
    for i in 0..<8 { pairing.addMicrophone([1], at: 20 + Double(i) * 0.05) }
    #expect(pairing.ready()?.reply == [0])
}

extension ListeningTests {
    static let reply = "Jupiter is the biggest, by a long way. It has more than twice the mass of all the other planets put together, and its great storm has been going for centuries."

    /// Plays the reply into a pretend room and pauses it when someone seems to talk, as the helper does.
    private func play(echo decibels: Float, over: String? = nil) async throws -> (startedAt: Double?, said: String?) {
        let reply = try await Room.shared.say(Self.reply, voice: "stuart_bell", decibels: -20)
        let user = try await Room.shared.say(over ?? "x", voice: "marius", decibels: -35)
        let echo = Echo()
        try await echo.load()
        let ears = try await Room.shared.ears()
        let seconds = 9.0
        var played = [Float](repeating: 0, count: Int(seconds * 16_000)), stopAt = Int.max, startedAt: Double?, everything: [String] = []
        let room = Room.reflections(decibels: decibels + 20)
        for start in stride(from: 0, to: played.count, by: 800) {
            for i in start..<start + 800 where i < stopAt && i < reply.count { played[i] = reply[i] }
            var heard = (start..<start + 800).map { i in
                room.reduce(Float.random(in: -1...1) * 0.0009) { $0 + (i >= $1.delay ? tanh(played[i - $1.delay] * 1.6) / 1.6 * $1.gain : 0) }
            }
            if over != nil { for i in 0..<800 where start + i >= 48_000 && start + i - 48_000 < user.count { heard[i] += user[start + i - 48_000] } }
            let clean = try await echo.clean(heard, reply: Array(played[start..<start + 800]))
            for event in try await ears.hear(clean.samples, overReply: clean.overReply) {
                switch event {
                case .started: startedAt = startedAt ?? Double(start) / 16_000; stopAt = min(stopAt, start + 2400)
                case .finished(let said, _): everything.append(said)
                }
            }
        }
        return (startedAt, everything.joined(separator: " "))
    }

    @Test(arguments: [-40, -30, -20, -12] as [Float]) func doesNotInterruptItself(echo: Float) async throws {
        let result = try await play(echo: echo)
        // The helper carries on after a pause like this, so it only matters if it thinks someone spoke.
        #expect(result.said.map { $0.isEmpty || Echo.isRepeat($0, of: Self.reply) } ?? true, "heard itself at \(echo) dB: \(result)")
    }

    @Test(arguments: [-40, -30, -25, -20] as [Float]) func canBeTalkedOver(echo: Float) async throws {
        let result = try await play(echo: echo, over: "Stop. Tell me about Mars instead.")
        print("talked over at \(echo) dB: \(result)")
        // Now and then the short first word is missed, and the next one stops the reply.
        #expect((result.startedAt ?? 0) >= 2.9 && (result.startedAt ?? 99) < 6)
        #expect(result.said?.contains("Mars") == true, "\(result)")
    }
}
