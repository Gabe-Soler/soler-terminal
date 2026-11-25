import Foundation

/// How a file differs from its last committed version.
enum AgentChangeKind: Equatable, Sendable {
    /// No committed version: the agent created it.
    case added
    case modified
    /// Committed, but no longer on disk.
    case deleted
}

/// One row of the follow-agent changes list.
struct AgentChangeSummary: Equatable, Sendable {
    let path: String
    let kind: AgentChangeKind
    let added: Int
    let removed: Int
    let lastEditAt: Date
}

/// Pure rules for the follow-agent changes tab: one list of every file the
/// agent touched, newest edit first, with +/- counts.
enum AgentChangeList {
    static func kind(baselineIsEmpty: Bool, fileExists: Bool) -> AgentChangeKind {
        if baselineIsEmpty { return .added }
        return fileExists ? .modified : .deleted
    }

    /// Files worth listing, newest edit first. A file the agent reverted, or one
    /// it was about to create but never wrote, has nothing to show.
    static func visible(_ entries: [AgentChangeSummary]) -> [AgentChangeSummary] {
        entries
            .filter { $0.added + $0.removed > 0 }
            .sorted { $0.lastEditAt > $1.lastEditAt }
    }

    static func totals(_ entries: [AgentChangeSummary]) -> (files: Int, added: Int, removed: Int) {
        let shown = visible(entries)
        return (shown.count, shown.reduce(0) { $0 + $1.added }, shown.reduce(0) { $0 + $1.removed })
    }

    /// `path` relative to the workspace folder, or unchanged when outside it.
    static func displayPath(_ path: String, root: String) -> String {
        let base = root.hasSuffix("/") ? root : root + "/"
        guard path.hasPrefix(base) else { return path }
        return String(path.dropFirst(base.count))
    }
}

/// Collapses a full-file diff listing to the changed lines plus a few lines of
/// context around each, so an expanded file in the changes list stays short.
enum LiveDiffHunks {
    enum Item: Equatable, Sendable {
        case row(LiveDiffRow)
        /// Unchanged lines left out between (or around) hunks.
        case gap(hiddenCount: Int)
    }

    static func items(rows: [LiveDiffRow], context: Int) -> [Item] {
        let changed = rows.indices.filter { rows[$0].kind != .unchanged }
        guard !changed.isEmpty else { return [] }
        var keep = [Bool](repeating: false, count: rows.count)
        for index in changed {
            for neighbour in max(0, index - context)...min(rows.count - 1, index + context) {
                keep[neighbour] = true
            }
        }
        var items: [Item] = []
        var hidden = 0
        for (index, row) in rows.enumerated() {
            if keep[index] {
                if hidden > 0 { items.append(.gap(hiddenCount: hidden)) }
                hidden = 0
                items.append(.row(row))
            } else {
                hidden += 1
            }
        }
        if hidden > 0 { items.append(.gap(hiddenCount: hidden)) }
        return items
    }
}
