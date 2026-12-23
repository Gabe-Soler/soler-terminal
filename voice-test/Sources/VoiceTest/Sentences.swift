import Foundation

/// Cuts a reply into sentences as it arrives, so speaking can start on the first one.
struct Sentences {
    private var pending = ""

    mutating func add(_ text: String) -> [String] {
        pending += text
        var ready: [String] = []
        while let end = boundary() {
            if let sentence = Self.spoken(String(pending[..<end])) { ready.append(sentence) }
            pending = String(pending[end...])
        }
        return ready
    }

    mutating func finish() -> String? {
        defer { pending = "" }
        return Self.spoken(pending)
    }

    /// A sentence has ended once the next word has begun. Until then, "3." could still become "3.5".
    private func boundary() -> String.Index? {
        var i = pending.startIndex
        while i < pending.endIndex {
            let next = pending.index(after: i)
            if pending[i] == "\n" { return next }
            if ".!?…".contains(pending[i]) {
                var after = next
                while after < pending.endIndex, "\"'”’).!?…*".contains(pending[after]) { after = pending.index(after: after) }
                guard after < pending.endIndex else { return nil }
                if pending[after].isWhitespace, !isPartOfSentence(at: i) { return after }
                i = after
                continue
            }
            i = next
        }
        return nil
    }

    private func isPartOfSentence(at dot: String.Index) -> Bool {
        guard pending[dot] == "." else { return false }
        // The number of a list item, not a sentence.
        if !pending[..<dot].isEmpty, pending[..<dot].allSatisfy(\.isNumber) { return true }
        let word = pending[..<dot].split(whereSeparator: \.isWhitespace).last.map { $0.lowercased() } ?? ""
        return ["mr", "mrs", "ms", "dr", "vs", "e.g", "i.e", "etc", "approx"].contains(word)
    }

    /// Drops markdown, which would otherwise be read out.
    static func spoken(_ text: String) -> String? {
        var text = text.replacingOccurrences(of: #"\[([^\]]+)\]\([^)]*\)"#, with: "$1", options: .regularExpression)
        text = text.replacingOccurrences(of: #"(?m)^\s*(#+|[-*•]|\d+\.)\s+"#, with: "", options: .regularExpression)
        text = text.replacingOccurrences(of: #"[*`]+"#, with: "", options: .regularExpression)
        text = text.replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression).trimmingCharacters(in: .whitespaces)
        return text.contains(where: { $0.isLetter || $0.isNumber }) ? text : nil
    }
}
