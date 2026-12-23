import AppKit
import Foundation
import Testing

#if canImport(cmux_DEV)
@testable import cmux_DEV
#elseif canImport(cmux)
@testable import cmux
#endif

@MainActor
@Suite("Command Mode")
struct CommandModeTests {
    private func makeDefaults() -> UserDefaults {
        let suite = "CommandModeTests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defaults.removePersistentDomain(forName: suite)
        return defaults
    }

    private func makeLauncher(_ script: String?) throws -> CommandModeLauncher {
        let home = FileManager.default.temporaryDirectory.appendingPathComponent("command-mode-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: home, withIntermediateDirectories: true)
        let launcher = CommandModeLauncher(environment: ["SOLER_ORCHESTRATOR_HOME": home.path])
        if let script {
            try "#!/bin/sh\n\(script)\n".write(to: launcher.launcherURL, atomically: true, encoding: .utf8)
            try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: launcher.launcherURL.path)
        }
        return launcher
    }

    @Test("Hiding the chat puts the right sidebar back as it was")
    func hidingRestoresTheSidebar() {
        let defaults = makeDefaults()
        let sidebar = FileExplorerState(defaults: defaults)
        sidebar.width = 260
        sidebar.mode = .find
        sidebar.isVisible = true

        sidebar.showCommandMode(defaults: defaults)
        #expect(sidebar.isVisible && sidebar.mode == .dock)
        #expect(sidebar.width == CommandModePresentation.defaultWidth)
        sidebar.width = 520
        sidebar.hideCommandMode(defaults: defaults)
        #expect(sidebar.isVisible && sidebar.mode == .find)
        #expect(sidebar.width == 260)

        sidebar.isVisible = false
        sidebar.showCommandMode(defaults: defaults)
        #expect(sidebar.width == 520)
        sidebar.hideCommandMode(defaults: defaults)
        #expect(!sidebar.isVisible)
        #expect(sidebar.width == 260)
    }

    @Test("Only the orchestrator's own local page counts as the chat")
    func recognizesTheChat() {
        #expect(CommandModeLauncher.isChat(URL(string: "http://127.0.0.1:5000/token/s/orchestrator")))
        #expect(!CommandModeLauncher.isChat(URL(string: "http://127.0.0.1:5000/token/s/other")))
        #expect(!CommandModeLauncher.isChat(URL(string: "https://example.com/s/orchestrator")))
        #expect(!CommandModeLauncher.isChat(nil))
    }

    @Test("The launcher's address is used, and its reason for failing is kept")
    func runsTheLauncher() async throws {
        let good = try makeLauncher("echo \"http://127.0.0.1:$PORT/t/s/orchestrator\"")
        #expect(try await good.chatURL(environment: ["PORT": "5000"]).port == 5000)
        await #expect(throws: CommandModeLauncher.Failure.failed("No Bun")) {
            try await makeLauncher("echo 'No Bun' >&2; exit 1").chatURL(environment: [:])
        }
        await #expect(throws: CommandModeLauncher.Failure.failed("")) {
            try await makeLauncher("echo https://example.com/s/orchestrator").chatURL(environment: [:])
        }
        await #expect(throws: CommandModeLauncher.Failure.notSetUp) {
            try await makeLauncher(nil).chatURL(environment: [:])
        }
    }
}

extension DockSocketLifecycleTests {
    @Test("The chat keeps one Dock tab, and the shortcut hides it without closing it")
    @MainActor
    func commandModeReusesItsTabAndHides() throws {
        try withDockShortcutHarness { app, _, _, dock, sidebar, window in
            let first = try #require(URL(string: "http://127.0.0.1:9/a/s/orchestrator"))
            let second = try #require(URL(string: "http://127.0.0.1:9/b/s/orchestrator"))
            let panelId = try #require(dock.openCommandModePanel(url: first))
            #expect(dock.commandModePanelId == panelId)
            #expect(dock.openCommandModePanel(url: second) == panelId)
            #expect(dock.isCommandModePanelSelected || dock.panels.count > 1)

            sidebar.showCommandMode()
            dock.focusPanelFromDockInteraction(panelId, window: window)
            #expect(dock.isCommandModePanelSelected)
            #expect(app.toggleCommandModeInActiveMainWindow(preferredWindow: window))
            #expect(!sidebar.isVisible)
            #expect(dock.panels[panelId] != nil)
        }
    }
}
