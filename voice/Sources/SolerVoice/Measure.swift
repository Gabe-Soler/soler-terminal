import AVFoundation
import FluidAudio

/// Holds a whole conversation using a computer voice as the user, in real time and without making a sound.
@MainActor func measure() async throws {
    setvbuf(stdout, nil, _IOLBF, 0)
    let lines = [
        "Hey, can you hear me okay?",
        "I'm thinking about adding a dark mode to my website, but, um, I'm not sure it's worth it. What do you think?",
        "Okay. What would you do first?",
        "What should I look at when a test only fails sometimes?",
        "Tell me a long story about Saturn.",
        "Stop, never mind. Which planet is the biggest?",
    ]
    let voice = PocketTtsManager()
    try await voice.initialize()
    var recordings: [[Float]] = []
    for line in lines {
        let file = FileManager.default.temporaryDirectory.appending(path: "voice-test-\(UUID().uuidString).wav")
        defer { try? FileManager.default.removeItem(at: file) }
        try await voice.synthesize(text: line, voice: "alba").write(to: file)
        recordings.append(try AudioConverter().resampleAudioFile(file))
    }

    let (audio, microphone) = AsyncStream.makeStream(of: [Float].self)
    let conversation = Conversation()
    var speaking: [Float] = []
    let clock = Task {
        var next = ContinuousClock.now
        while !Task.isCancelled {
            let step = 800
            // A real room is never perfectly silent.
            var samples = (0..<step).map { _ in Float.random(in: -0.0008...0.0008) }
            for i in 0..<min(step, speaking.count) { samples[i] += speaking[i] }
            speaking.removeFirst(min(step, speaking.count))
            microphone.yield(samples)
            next += .milliseconds(50)
            try? await Task.sleep(until: next)
        }
    }
    await conversation.start(recording: audio)
    if let problem = conversation.problem { throw Problem(problem) }
    for (number, recording) in recordings.enumerated() {
        speaking = recording
        let deadline = ContinuousClock.now + .seconds(12)
        while ContinuousClock.now < deadline, conversation.problem == nil {
            try await Task.sleep(for: .milliseconds(20))
            guard conversation.turns.count > number, conversation.turns[number].sound != nil else { continue }
            // The first reply is heard out. The rest are talked over after two seconds.
            if number == 0 ? conversation.state == .listening : conversation.state == .speaking { break }
        }
        try await Task.sleep(for: .seconds(number == 0 ? 0.5 : 2))
    }
    for turn in conversation.turns {
        func show(_ time: Duration?) -> String { time.map(seconds) ?? "none" }
        print("wait \(show(turn.sound)) | noticed \(show(turn.sent)) | first sentence \(show(turn.sentence))\(turn.interrupted ? " | interrupted" : "")\n   heard: \(turn.said)\n   reply: \(turn.reply.prefix(110))")
    }
    print("turns \(conversation.turns.count) of \(lines.count), typical wait \(conversation.typical.map(seconds) ?? "none"), problem: \(conversation.problem ?? "none")")
    clock.cancel()
    conversation.stop()
    exit(0)
}
