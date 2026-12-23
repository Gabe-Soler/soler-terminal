import Foundation

/// Lines up what the microphone heard with what was being played at that moment. The two arrive separately.
struct Pairing {
    private static let rate = Double(Ears.rate)
    /// How far the microphone gets ahead before it stops waiting for the matching sound.
    private static let patience = 0.3

    private var microphone: [(samples: [Float], time: Double)] = []
    private var reply: [Float] = []
    private var replyStart = 0.0
    private var next: Int?

    private var replyEnd: Double { replyStart + Double(reply.count) / Self.rate }

    mutating func addMicrophone(_ samples: [Float], at time: Double) {
        microphone.append((samples, time))
    }

    mutating func addReply(_ samples: [Float], at time: Double) {
        let gap = Int(((time - replyEnd) * Self.rate).rounded())
        if reply.isEmpty || gap > Ears.rate || gap < -Ears.rate / 10 {
            reply = []
            replyStart = time
            next = nil
        } else if gap > 160 {
            reply += [Float](repeating: 0, count: gap)
        }
        reply += samples
        let old = reply.count - Ears.rate * 2
        if old > 0 {
            reply.removeFirst(old)
            replyStart += Double(old) / Self.rate
            next = next.map { $0 - old }
        }
    }

    mutating func ready() -> (microphone: [Float], reply: [Float])? {
        guard let first = microphone.first, let last = microphone.last else { return nil }
        let end = first.time + Double(first.samples.count) / Self.rate
        guard replyEnd >= end || last.time - first.time > Self.patience else { return nil }
        microphone.removeFirst()
        var start = Int(((first.time - replyStart) * Self.rate).rounded())
        // Clock readings wobble by a few samples, which mustn't chop up the sound.
        if let next, abs(next - start) < 160 { start = next }
        next = start + first.samples.count
        return (first.samples, first.samples.indices.map { reply.indices.contains(start + $0) ? reply[start + $0] : 0 })
    }
}
