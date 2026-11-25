import Foundation
import Testing

#if canImport(cmux_DEV)
@testable import cmux_DEV
#elseif canImport(cmux)
@testable import cmux
#endif

@Suite("Follow-agent changes list")
struct AgentChangeListTests {
    private func entry(_ path: String, _ kind: AgentChangeKind, _ added: Int, _ removed: Int, at seconds: TimeInterval) -> AgentChangeSummary {
        AgentChangeSummary(path: path, kind: kind, added: added, removed: removed, lastEditAt: Date(timeIntervalSince1970: seconds))
    }

    @Test("A file with no committed version is added; a missing committed file is deleted")
    func classifiesChanges() {
        #expect(AgentChangeList.kind(baselineIsEmpty: true, fileExists: true) == .added)
        #expect(AgentChangeList.kind(baselineIsEmpty: false, fileExists: true) == .modified)
        #expect(AgentChangeList.kind(baselineIsEmpty: false, fileExists: false) == .deleted)
        #expect(AgentChangeList.kind(baselineIsEmpty: true, fileExists: false) == .added)
    }

    @Test("Newest edit first, and files with nothing left to show are dropped")
    func visibleEntries() {
        let entries = [
            entry("/r/a.swift", .modified, 3, 1, at: 10),
            entry("/r/reverted.swift", .modified, 0, 0, at: 30),
            entry("/r/new.swift", .added, 12, 0, at: 20),
            entry("/r/gone.swift", .deleted, 0, 40, at: 5),
            entry("/r/never-written.swift", .added, 0, 0, at: 40),
        ]
        #expect(AgentChangeList.visible(entries).map(\.path) == ["/r/new.swift", "/r/a.swift", "/r/gone.swift"])
    }

    @Test("Totals add up the visible files")
    func totals() {
        let entries = [
            entry("/r/a.swift", .modified, 3, 1, at: 1),
            entry("/r/b.swift", .added, 12, 0, at: 2),
            entry("/r/c.swift", .modified, 0, 0, at: 3),
        ]
        let totals = AgentChangeList.totals(entries)
        #expect(totals.files == 2)
        #expect(totals.added == 15)
        #expect(totals.removed == 1)
    }

    @Test("Paths show relative to the workspace folder")
    func relativePaths() {
        #expect(AgentChangeList.displayPath("/r/src/app.ts", root: "/r") == "src/app.ts")
        #expect(AgentChangeList.displayPath("/r/src/app.ts", root: "/r/") == "src/app.ts")
        #expect(AgentChangeList.displayPath("/elsewhere/x.ts", root: "/r") == "/elsewhere/x.ts")
    }
}

@Suite("Live diff hunks")
struct LiveDiffHunksTests {
    private func rows(_ kinds: [LiveDiffRow.Kind]) -> [LiveDiffRow] {
        kinds.enumerated().map { LiveDiffRow(id: $0.offset, text: "l\($0.offset)", kind: $0.element, oldNumber: nil, newNumber: nil) }
    }

    @Test("Only changed lines and their context are shown; long unchanged runs collapse")
    func collapsesUnchangedRuns() {
        // 10 unchanged, 1 added, 10 unchanged, 1 removed, 10 unchanged
        let kinds: [LiveDiffRow.Kind] = Array(repeating: .unchanged, count: 10) + [.added]
            + Array(repeating: .unchanged, count: 10) + [.removed] + Array(repeating: .unchanged, count: 10)
        let items = LiveDiffHunks.items(rows: rows(kinds), context: 2)
        let shown = items.compactMap { item -> Int? in if case .row(let row) = item { return row.id } else { return nil } }
        #expect(shown == [8, 9, 10, 11, 12, 19, 20, 21, 22, 23])
        #expect(items.first == .gap(hiddenCount: 8))
        #expect(items.last == .gap(hiddenCount: 8))
        #expect(items.contains(.gap(hiddenCount: 6)))
    }

    @Test("A file with no changes shows nothing")
    func unchangedFileIsEmpty() {
        #expect(LiveDiffHunks.items(rows: rows([.unchanged, .unchanged]), context: 3).isEmpty)
    }

    @Test("Close changes merge into one hunk without a gap")
    func mergesCloseChanges() {
        let items = LiveDiffHunks.items(rows: rows([.added, .unchanged, .unchanged, .removed]), context: 2)
        #expect(items.count == 4)
        #expect(!items.contains { if case .gap = $0 { return true } else { return false } })
    }
}
