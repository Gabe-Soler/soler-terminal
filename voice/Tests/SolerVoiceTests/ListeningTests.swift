import FluidAudio
import Foundation
import Testing
@testable import SolerVoice

/// Uses the real speech models with computer voices, so it needs `./build.sh` to have downloaded them.
@Suite(.serialized, .enabled(if: Room.hasModels)) struct ListeningTests {
    @Test(arguments: [(-30, -65), (-40, -55), (-45, -60), (-50, -62)] as [(Float, Float)])
    func hearsQuietVoicesInOrdinaryRooms(voice: Float, background: Float) async throws {
        for line in ["Yes.", "Can you add a dark mode to my website?"] {
            let audio = Room.mix(try await Room.shared.say(line, voice: "marius", decibels: voice), at: 1, seconds: 6, background: background)
            let ears = try await Room.shared.ears()
            var heard: [String] = []
            var took = 0.0
            for (index, step) in Room.steps(audio).enumerated() where heard.isEmpty {
                for case .finished(let said, _) in try await ears.hear(step) { heard.append(said); took = Double(index) * 0.05 }
            }
            // This is about hearing all of it, and only once. The transcriber can still mishear a word this quiet.
            #expect(heard.count == 1 && heard[0].contains(line == "Yes." ? "." : "website"), "heard \(heard) at \(voice) dB over \(background) dB")
            print("heard \(heard) at \(voice) over \(background), after \(took)s")
        }
    }

    @Test func aLoudKnockDoesNotHideQuietWords() async throws {
        var audio = Room.mix(try await Room.shared.say("Can you add a dark mode to my website?", voice: "marius", decibels: -42), at: 1, seconds: 6, background: -62)
        for i in 0..<1600 { audio[13_500 + i] += Float.random(in: -0.6...0.6) * exp(-Float(i) / 300) }
        let ears = try await Room.shared.ears()
        var heard: [String] = []
        for step in Room.steps(audio) { for case .finished(let said, _) in try await ears.hear(step) where !said.isEmpty { heard.append(said) } }
        #expect(heard == ["Can you add a dark mode to my website?"])
    }
}
