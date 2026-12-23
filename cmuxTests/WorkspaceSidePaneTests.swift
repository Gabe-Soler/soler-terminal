import AppKit
import Bonsplit
import Foundation
import Testing

#if canImport(cmux_DEV)
@testable import cmux_DEV
#elseif canImport(cmux)
@testable import cmux
#endif

@MainActor
@Suite("Workspace side pane", .serialized)
struct WorkspaceSidePaneTests {
    private func withWorkspace(_ body: (Workspace, UUID) throws -> Void) throws {
        _ = NSApplication.shared
        let workspace = Workspace()
        defer { workspace.teardownAllPanels() }
        try body(workspace, try #require(workspace.focusedPanelId))
    }

    private func makeFile(_ name: String = UUID().uuidString, ext: String = "txt") throws -> String {
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent(name).appendingPathExtension(ext)
        try "contents".write(to: url, atomically: true, encoding: .utf8)
        return url.path
    }

    private func url(_ path: String) throws -> URL {
        try #require(URL(string: "http://127.0.0.1:9/\(path)"))
    }

    private func paneCount(_ workspace: Workspace) -> Int {
        workspace.bonsplitController.allPaneIds.count
    }

    @Test("The next preview replaces the last one, and the keyboard stays in the terminal")
    func previewsReplaceEachOther() throws {
        try withWorkspace { workspace, terminal in
            let first = try #require(workspace.openURLInSidePane(url("a"), from: terminal, keep: false, focus: false))
            let pane = try #require(workspace.paneId(forPanelId: first.id))
            #expect(pane != workspace.paneId(forPanelId: terminal))
            let file = try #require(workspace.openFileInSidePane(makeFile(), from: terminal, keep: false, focus: false))
            let last = try #require(workspace.openURLInSidePane(url("b"), from: terminal, keep: false, focus: false))

            #expect(paneCount(workspace) == 2)
            #expect(workspace.panels[first.id] == nil)
            #expect(workspace.panels[file.id] == nil)
            #expect(workspace.bonsplitController.tabs(inPane: pane).count == 1)
            #expect(workspace.isSidePanePreview(last.id))
            #expect(workspace.focusedPanelId == terminal)
        }
    }

    @Test("Clicking an open link shows its tab instead of adding one")
    func openLinkIsReused() throws {
        try withWorkspace { workspace, terminal in
            let first = try #require(workspace.openURLInSidePane(url("a"), from: terminal, keep: true, focus: false))
            _ = workspace.openURLInSidePane(try url("b"), from: terminal, keep: true, focus: false)
            let again = workspace.openURLInSidePane(try url("a"), from: terminal, keep: false, focus: false)

            #expect(again?.id == first.id)
            let pane = try #require(workspace.paneId(forPanelId: first.id))
            #expect(workspace.bonsplitController.tabs(inPane: pane).count == 2)
            #expect(workspace.bonsplitController.selectedTab(inPane: pane)?.id == workspace.surfaceIdFromPanelId(first.id))
            #expect(!workspace.isSidePanePreview(first.id))
            #expect(workspace.focusedPanelId == terminal)
        }
    }

    @Test("Double-click, pinning and using the page each keep a preview")
    func previewsCanBeKept() throws {
        try withWorkspace { workspace, terminal in
            let first = try #require(workspace.openURLInSidePane(url("a"), from: terminal, keep: false, focus: false))
            let firstTab = try #require(workspace.surfaceIdFromPanelId(first.id))
            let pane = try #require(workspace.paneId(forPanelId: first.id))
            #expect(workspace.bonsplitController.onTabZoomToggleRequest?(firstTab, pane) == true)
            #expect(!workspace.bonsplitController.isSplitZoomed)
            #expect(!workspace.isSidePanePreview(first.id))

            let second = try #require(workspace.openURLInSidePane(url("b"), from: terminal, keep: false, focus: false))
            second.onUserInteraction?()
            let third = try #require(workspace.openURLInSidePane(url("c"), from: terminal, keep: false, focus: false))
            workspace.setPanelPinned(panelId: third.id, pinned: true)
            _ = workspace.openURLInSidePane(try url("d"), from: terminal, keep: false, focus: false)

            for kept in [first, second, third] { #expect(workspace.panels[kept.id] != nil) }
            #expect(workspace.bonsplitController.tabs(inPane: pane).count == 4)
        }
    }

    @Test("The preview label shows only while a tab is the preview")
    func previewLabel() throws {
        try withWorkspace { workspace, terminal in
            let file = try #require(workspace.openFileInSidePane(makeFile(), from: terminal, keep: false, focus: false))
            let tab = try #require(workspace.surfaceIdFromPanelId(file.id))
            let label = workspace.resolvedPanelTitle(panelId: file.id, fallback: file.displayTitle)
            #expect(label != file.displayTitle)
            #expect(workspace.panelTitle(panelId: file.id) == file.displayTitle)
            #expect(workspace.bonsplitController.tab(tab)?.title == label)
            workspace.keepSidePanePreview(file.id)
            #expect(workspace.bonsplitController.tab(tab)?.title == file.displayTitle)
        }
    }

    @Test("A click from the rightmost terminal reuses the side pane")
    func rightmostTerminalReusesSidePane() throws {
        try withWorkspace { workspace, terminal in
            let page = try #require(workspace.openURLInSidePane(url("a"), from: terminal, keep: true, focus: false))
            let right = try #require(workspace.newTerminalSplit(from: page.id, orientation: .horizontal))
            #expect(paneCount(workspace) == 3)
            let next = try #require(workspace.openURLInSidePane(url("b"), from: right.id, keep: true, focus: false))
            #expect(paneCount(workspace) == 3)
            #expect(workspace.paneId(forPanelId: next.id) == workspace.paneId(forPanelId: page.id))
        }
    }

    @Test("Another terminal beside the chat is not covered")
    func terminalsAreNotCovered() throws {
        try withWorkspace { workspace, terminal in
            let other = try #require(workspace.newTerminalSplit(from: terminal, orientation: .horizontal))
            let page = try #require(workspace.openURLInSidePane(url("a"), from: terminal, keep: false, focus: false))
            #expect(workspace.paneId(forPanelId: page.id) != workspace.paneId(forPanelId: other.id))
            #expect(paneCount(workspace) == 3)
        }
    }

    @Test("Agent changes join the side pane without covering what is being read")
    func agentChangesOpenBehind() throws {
        try withWorkspace { workspace, terminal in
            let page = try #require(workspace.openURLInSidePane(url("a"), from: terminal, keep: false, focus: false))
            let pane = try #require(workspace.paneId(forPanelId: page.id))
            let changes = try #require(workspace.openFilePreviewInSidePaneBackground(NSTemporaryDirectory(), from: terminal))
            #expect(paneCount(workspace) == 2)
            #expect(workspace.paneId(forPanelId: changes.id) == pane)
            #expect(workspace.bonsplitController.selectedTab(inPane: pane)?.id == workspace.surfaceIdFromPanelId(page.id))
            #expect(workspace.focusedPanelId == terminal)
        }
    }

    @Test("Command-Shift-click's kept tab takes the keyboard")
    func keptTabTakesFocus() throws {
        try withWorkspace { workspace, terminal in
            let page = try #require(workspace.openURLInSidePane(url("a"), from: terminal, keep: true, focus: true))
            #expect(workspace.focusedPanelId == page.id)
            #expect(!workspace.isSidePanePreview(page.id))
        }
    }
}
