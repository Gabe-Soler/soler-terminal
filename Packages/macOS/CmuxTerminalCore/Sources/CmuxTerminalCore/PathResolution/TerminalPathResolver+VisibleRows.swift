import Foundation

extension TerminalPathResolver {
    /// How many rows one path may be broken over.
    private static let maximumJoinedRows = 4

    /// Resolves the path under a cell of the visible terminal rows.
    ///
    /// Tried in order, each only when it names an existing file:
    /// 1. the text on the row itself;
    /// 2. a path an agent broke over several rows. Agents wrap their own
    ///    output, so the terminal sees separate rows, not one wrapped line;
    /// 3. the end of the path of a file an agent edited here, for a bare name
    ///    whose folder is not the terminal's.
    ///
    /// - Parameters:
    ///   - lines: The visible rows, top to bottom.
    ///   - row: The zero-based row under the cursor.
    ///   - column: The zero-based column under the cursor.
    ///   - cwd: The surface's working directory.
    ///   - recentPaths: Absolute paths agents edited here, newest first.
    /// - Returns: The token plus its resolved path, or `nil`.
    public func resolveVisiblePath(
        lines: [String],
        row: Int,
        column: Int,
        cwd: String,
        recentPaths: [String] = []
    ) -> (rawToken: String, path: String)? {
        guard lines.indices.contains(row) else { return nil }
        if let resolution = resolveVisibleLinePath(lines[row], column: column, cwd: cwd) {
            return resolution
        }

        let joined = Self.joinedTokens(lines: lines, row: row, column: column)
        for token in joined {
            if let path = resolveOpenURLFilePath(token, cwd: cwd) { return (token, path) }
        }
        guard !recentPaths.isEmpty, let word = Self.words(in: lines[row]).first(where: { $0.columns.contains(column) }) else {
            return nil
        }
        for token in [Self.trimmingOpeningPunctuation(word.text)] + joined {
            if let path = recentPath(named: token, in: recentPaths) { return (token, path) }
        }
        return nil
    }

    /// The newest edited file whose path ends with `token`, by whole components.
    private func recentPath(named token: String, in recentPaths: [String]) -> String? {
        let trimmed = token.trimmingTrailingTerminalPunctuation()
        // `orbit.swift:7:2` names orbit.swift.
        let withoutLocation = trimmed.replacing(#/(?::[0-9]+){1,2}$/#, with: "")
        for name in [trimmed, withoutLocation] where !name.isEmpty && !name.hasPrefix("/") && !name.hasPrefix("~") {
            if let path = recentPaths.first(where: { $0.hasSuffix("/" + name) && fileExists($0) }) { return path }
        }
        return nil
    }

    private struct Word {
        let text: String
        let columns: Range<Int>
    }

    /// The whitespace-separated words of a row.
    private static func words(in line: String) -> [Word] {
        var words: [Word] = []
        var current = "", start = 0, column = 0
        for character in line {
            if character.isWhitespace {
                if !current.isEmpty { words.append(Word(text: current, columns: start..<column)) }
                current = ""
            } else {
                if current.isEmpty { start = column }
                current.append(character)
            }
            column += 1
        }
        if !current.isEmpty { words.append(Word(text: current, columns: start..<column)) }
        return words
    }

    /// The word under the cursor joined with the rows it may continue on,
    /// longest first. A word continues onto the next row only from the end of
    /// its row to the start of the next.
    private static func joinedTokens(lines: [String], row: Int, column: Int) -> [String] {
        let clicked = words(in: lines[row])
        guard let index = clicked.firstIndex(where: { $0.columns.contains(column) }) else { return [] }

        var before: [String] = []
        var above = row - 1
        var reachesStart = index == 0
        while reachesStart, above >= 0, before.count < maximumJoinedRows - 1 {
            let words = words(in: lines[above])
            guard let last = words.last else { break }
            before.append(last.text)
            reachesStart = words.count == 1
            above -= 1
        }

        var after: [String] = []
        var below = row + 1
        var reachesEnd = index == clicked.count - 1
        while reachesEnd, below < lines.count, after.count < maximumJoinedRows - 1 {
            let words = words(in: lines[below])
            guard let first = words.first else { break }
            after.append(first.text)
            reachesEnd = words.count == 1
            below += 1
        }

        var tokens: [(rows: Int, text: String)] = []
        for up in 0...before.count {
            for down in 0...after.count where up + down > 0 && up + down < maximumJoinedRows {
                let text = before.prefix(up).reversed().joined() + clicked[index].text + after.prefix(down).joined()
                // Two ordinary words can spell a file name; a path has a folder or an extension.
                guard text.contains("/") || text.contains(".") else { continue }
                tokens.append((up + down, trimmingOpeningPunctuation(text)))
            }
        }
        return tokens.sorted { $0.rows > $1.rows }.map(\.text)
    }

    /// Drops an opening bracket or quote written before a path.
    private static func trimmingOpeningPunctuation(_ token: String) -> String {
        String(token.drop { "([{<\"'`“‘«".contains($0) })
    }
}
