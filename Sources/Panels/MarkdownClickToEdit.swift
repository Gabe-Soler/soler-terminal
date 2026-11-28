import Foundation

/// Click-to-edit for the Markdown preview: finds where in the Markdown source
/// a click on the rendered page landed, so the editor opens with its cursor
/// at the text that was clicked.
///
/// The preview sends a short run of the rendered text around the click (a
/// ``Request/snippet``), which occurrence of that run it was, and where the
/// click fell inside it. Rendered text has no Markdown markup, but a run taken
/// from one text node is usually present in the source verbatim; whitespace
/// may differ (indentation, wrapped lines), so runs of whitespace match any
/// whitespace. When the run cannot be found, the click's vertical position on
/// the page picks a proportional line instead.
enum MarkdownClickToEdit {
    struct Request: Equatable {
        /// Rendered text around the click, taken from a single text node.
        var snippet: String
        /// How many times `snippet` appears in the rendered text before this one.
        var occurrence: Int
        /// The click's position within `snippet`, in UTF-16 units.
        var caretDelta: Int
        /// The click's vertical position on the page, from 0 (top) to 1 (bottom).
        var fraction: Double

        init(snippet: String, occurrence: Int, caretDelta: Int, fraction: Double) {
            self.snippet = snippet
            self.occurrence = max(0, occurrence)
            self.caretDelta = max(0, caretDelta)
            self.fraction = fraction.isFinite ? min(max(fraction, 0), 1) : 0
        }

        /// Parses the preview's `editAtPoint` message body.
        init?(messageBody body: [String: Any]) {
            guard body["action"] as? String == "editAtPoint" else { return nil }
            self.init(
                snippet: body["snippet"] as? String ?? "",
                occurrence: (body["occurrence"] as? NSNumber)?.intValue ?? 0,
                caretDelta: (body["caretDelta"] as? NSNumber)?.intValue ?? 0,
                fraction: (body["fraction"] as? NSNumber)?.doubleValue ?? 0
            )
        }
    }

    /// The cursor location (a UTF-16 offset into `source`) for `request`.
    static func caretLocation(in source: String, for request: Request) -> Int {
        let text = source as NSString
        if let location = snippetLocation(in: text, for: request) {
            return min(max(location, 0), text.length)
        }
        return lineStart(in: text, fraction: request.fraction)
    }

    private static func snippetLocation(in text: NSString, for request: Request) -> Int? {
        let snippet = request.snippet as NSString
        guard snippet.length > 0,
              snippet.rangeOfCharacter(from: CharacterSet.whitespacesAndNewlines.inverted).location != NSNotFound,
              let regex = flexibleWhitespaceRegex(for: request.snippet) else { return nil }
        let matches = regex.matches(in: text as String, range: NSRange(location: 0, length: text.length))
        guard !matches.isEmpty else { return nil }
        let match = matches[min(request.occurrence, matches.count - 1)].range
        let delta = min(request.caretDelta, snippet.length)
        var location = location(
            inMatch: match,
            of: text,
            afterNonWhitespaceCount: nonWhitespaceCount(in: snippet, upTo: delta)
        )
        // A click just after a space lands after the source's whitespace too.
        if delta > 0, isWhitespace(snippet.character(at: delta - 1)) {
            while location < NSMaxRange(match), isWhitespace(text.character(at: location)) {
                location += 1
            }
        }
        return location
    }

    /// A pattern matching `snippet` literally, except that each whitespace run
    /// matches any non-empty whitespace run.
    private static func flexibleWhitespaceRegex(for snippet: String) -> NSRegularExpression? {
        let parts = snippet
            .components(separatedBy: .whitespacesAndNewlines)
            .filter { !$0.isEmpty }
            .map(NSRegularExpression.escapedPattern(for:))
        guard !parts.isEmpty else { return nil }
        var pattern = parts.joined(separator: "\\s+")
        if let first = snippet.unicodeScalars.first, CharacterSet.whitespacesAndNewlines.contains(first) {
            pattern = "(?<=\\s|^)" + pattern
        }
        return try? NSRegularExpression(pattern: pattern)
    }

    private static func nonWhitespaceCount(in text: NSString, upTo end: Int) -> Int {
        var count = 0
        for index in 0..<end where !isWhitespace(text.character(at: index)) {
            count += 1
        }
        return count
    }

    /// The offset in `match` just past its first `count` non-whitespace units.
    private static func location(inMatch match: NSRange, of text: NSString, afterNonWhitespaceCount count: Int) -> Int {
        var remaining = count
        var index = match.location
        let end = NSMaxRange(match)
        while index < end, remaining > 0 {
            if !isWhitespace(text.character(at: index)) { remaining -= 1 }
            index += 1
        }
        return index
    }

    private static func isWhitespace(_ unit: unichar) -> Bool {
        guard let scalar = Unicode.Scalar(unit) else { return false }
        return CharacterSet.whitespacesAndNewlines.contains(scalar)
    }

    private static func lineStart(in text: NSString, fraction: Double) -> Int {
        guard text.length > 0 else { return 0 }
        var lineStarts = [0]
        for index in 0..<text.length where text.character(at: index) == 0x0A && index + 1 < text.length {
            lineStarts.append(index + 1)
        }
        let line = min(Int(fraction * Double(lineStarts.count)), lineStarts.count - 1)
        return lineStarts[line]
    }
}
