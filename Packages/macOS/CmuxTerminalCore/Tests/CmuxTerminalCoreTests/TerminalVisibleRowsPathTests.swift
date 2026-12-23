import Foundation
import Testing
import CmuxTerminalCore

@Suite struct TerminalVisibleRowsPathTests {
    private let notes = "/private/tmp/scratch/pane-test/notes.md"

    private func resolver(_ existing: String...) -> TerminalPathResolver {
        let paths = Set(existing)
        return TerminalPathResolver(fileExists: { paths.contains(($0 as NSString).standardizingPath) })
    }

    @Test("A path an agent broke over two rows opens from either row", arguments: [0, 1])
    func joinsTwoRows(row: Int) {
        let lines = ["  /private/tmp/scratch/pane-te", "  st/notes.md"]
        #expect(resolver(notes).resolveVisiblePath(lines: lines, row: row, column: 4, cwd: "/repo")?.path == notes)
    }

    @Test("Three rows, a bullet, brackets and a line number", arguments: [0, 1, 2])
    func joinsThreeRows(row: Int) {
        let lines = ["- (/private/tmp/scr", "  atch/pane-test/no", "  tes.md:12), then more"]
        #expect(resolver(notes).resolveVisiblePath(lines: lines, row: row, column: 5, cwd: "/repo")?.path == notes)
    }

    @Test("A split relative path resolves against the folder and the git root above it")
    func joinsRelativePath() {
        let file = "/repo/Sources/Panels/FilePreviewPanel.swift"
        let lines = ["see Sources/Panels/FileP", "reviewPanel.swift now"]
        #expect(resolver(file).resolveVisiblePath(lines: lines, row: 0, column: 8, cwd: "/repo")?.path == file)
        #expect(
            resolver(file, "/repo/.git").resolveVisiblePath(lines: lines, row: 1, column: 2, cwd: "/repo/web")?.path == file
        )
    }

    @Test("Rows are not joined into a file that doesn't exist, or past a word in between")
    func doesNotInventPaths() {
        let split = ["  /private/tmp/scratch/pane-te", "  st/notes.md"]
        #expect(resolver().resolveVisiblePath(lines: split, row: 0, column: 4, cwd: "/repo") == nil)
        let apart = ["/private/tmp/scratch/pane-te and", "st/notes.md"]
        #expect(resolver(notes).resolveVisiblePath(lines: apart, row: 0, column: 4, cwd: "/repo") == nil)
        let blank = ["/private/tmp/scratch/pane-te", "", "st/notes.md"]
        #expect(resolver(notes).resolveVisiblePath(lines: blank, row: 0, column: 4, cwd: "/repo") == nil)
    }

    @Test("A file on its own row wins over a join")
    func wholeRowWins() {
        let result = resolver("/repo/a", "/repo/ab").resolveVisiblePath(
            lines: ["a", "b"], row: 0, column: 0, cwd: "/repo"
        )
        #expect(result?.path == "/repo/a")
    }

    @Test("A short name finds the newest file an agent edited", arguments: ["orbit.swift", "pane-test/orbit.swift", "orbit.swift:7", "(orbit.swift),"])
    func recentName(token: String) {
        let newest = "/private/tmp/new/pane-test/orbit.swift", older = "/private/tmp/old/pane-test/orbit.swift"
        let result = resolver(newest, older).resolveVisiblePath(
            lines: ["open \(token) now"], row: 0, column: 7, cwd: "/repo", recentPaths: [newest, older]
        )
        #expect(result?.path == newest)
    }

    @Test("The chat's own folder wins, and only whole names that still exist match")
    func recentNameLimits() {
        let edited = "/private/tmp/new/orbit.swift", own = "/repo/orbit.swift"
        let lines = ["orbit.swift bit.swift ../orbit.swift"]
        func path(_ resolver: TerminalPathResolver, _ column: Int) -> String? {
            resolver.resolveVisiblePath(lines: lines, row: 0, column: column, cwd: "/repo", recentPaths: [edited])?.path
        }
        #expect(path(resolver(edited, own), 2) == own)
        #expect(path(resolver(edited), 14) == nil)
        #expect(path(resolver(edited), 26) == nil)
        #expect(path(resolver(), 2) == nil)
    }
}
