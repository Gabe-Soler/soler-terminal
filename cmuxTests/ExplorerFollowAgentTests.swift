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
@Suite("Follow-agent Changes tab", .serialized)
struct ExplorerFollowAgentTests {
    /// A chat in a terminal with a page open beside it.
    @MainActor
    private struct Fixture {
        let manager: TabManager
        let workspace: Workspace
        let state: ExplorerColumnState
        let terminal: UUID
        let page: UUID
        let pane: PaneID

        var shown: UUID? {
            workspace.bonsplitController.selectedTab(inPane: pane).flatMap { workspace.panelIdFromSurfaceId($0.id) }
        }
        var changes: UUID? { state.followChangesPanelIdByWorkspace[workspace.id] }

        func edit(by agent: UUID? = nil) {
            ExplorerFollowAgent.enqueue(
                path: NSTemporaryDirectory() + "follow-\(UUID().uuidString).txt", agent: "Claude",
                workspace: workspace, agentPanelId: agent ?? terminal, state: state
            )
        }

        func prompt() {
            ExplorerFollowAgent.turnStarted(workspaceId: workspace.id, agentPanelId: terminal, state: state)
        }
    }

    private func withFixture(_ body: (Fixture) throws -> Void) throws {
        _ = NSApplication.shared
        let suite = "ExplorerFollowAgentTests.\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let manager = TabManager(autoWelcomeIfNeeded: false)
        let workspace = try #require(manager.selectedWorkspace)
        defer { workspace.teardownAllPanels() }
        let terminal = try #require(workspace.focusedPanelId)
        let url = try #require(URL(string: "http://127.0.0.1:9/a"))
        let page = try #require(workspace.openURLInSidePane(url, from: terminal, keep: true, focus: false))
        try body(Fixture(
            manager: manager, workspace: workspace, state: ExplorerColumnState(defaults: defaults),
            terminal: terminal, page: page.id, pane: #require(workspace.paneId(forPanelId: page.id))
        ))
    }

    @Test("The first edit shows the Changes tab and leaves the keyboard in the chat")
    func firstEditShowsChanges() throws {
        try withFixture { fixture in
            fixture.edit()
            #expect(fixture.changes != nil)
            #expect(fixture.shown == fixture.changes)
            #expect(fixture.workspace.focusedPanelId == fixture.terminal)
        }
    }

    @Test("Switching tabs sticks for the rest of the turn; the next turn shows Changes again")
    func switchingAwaySticksForTheTurn() throws {
        try withFixture { fixture in
            fixture.prompt()
            fixture.edit()
            let page = try #require(fixture.workspace.surfaceIdFromPanelId(fixture.page))
            fixture.workspace.bonsplitController.selectTab(page)
            fixture.workspace.focusPanel(fixture.terminal)
            fixture.edit()
            #expect(fixture.shown == fixture.page)

            fixture.prompt()
            #expect(fixture.shown == fixture.page)
            fixture.edit()
            #expect(fixture.shown == fixture.changes)
            #expect(fixture.workspace.focusedPanelId == fixture.terminal)
        }
    }

    @Test("Changes never takes over the tab the person is typing in")
    func doesNotInterruptTheSidePane() throws {
        try withFixture { fixture in
            fixture.workspace.focusPanel(fixture.page)
            fixture.edit()
            #expect(fixture.changes != nil)
            #expect(fixture.shown == fixture.page)
            #expect(fixture.workspace.focusedPanelId == fixture.page)

            fixture.workspace.focusPanel(fixture.terminal)
            fixture.edit()
            #expect(fixture.shown == fixture.changes)
        }
    }
}
