import AppKit
import CmuxControlSocket
import CmuxSettings

/// Command Mode: the orchestrator chat in the right Dock.
extension AppDelegate {
    /// Shows the chat, or hides it if it's already in front. Hiding only hides:
    /// the chat's server and the workers it started keep running.
    @discardableResult
    func toggleCommandModeInActiveMainWindow(preferredWindow: NSWindow? = nil) -> Bool {
        guard let context = preferredRegisteredMainWindowContext(preferredWindow: preferredWindow),
              let sidebar = context.fileExplorerState ?? fileExplorerState else { return false }
        let dock = context.windowDockStore(notificationStore: notificationStore)
        if sidebar.isVisible, sidebar.mode == .dock, dock.isCommandModePanelSelected {
            sidebar.hideCommandMode()
            _ = context.keyboardFocusCoordinator.restoreTerminalFocusAfterRightSidebarHiddenIfNeeded()
            return true
        }
        guard BrowserAvailabilitySettings.isEnabled(), !sidebar.isOpeningCommandMode else { return false }
        sidebar.isOpeningCommandMode = true
        // The page is still there from last time, so it can show before the server answers.
        if let panelId = dock.commandModePanelId { showCommandMode(panelId, dock: dock, context: context) }
        Task { @MainActor [weak self, weak context] in
            defer { sidebar.isOpeningCommandMode = false }
            do {
                let url = try await CommandModeLauncher().chatURL(environment: Self.commandModeEnvironment())
                guard let self, let context else { return }
                let shown = dock.commandModePanelId
                guard let panelId = dock.openCommandModePanel(url: url) else { return NSSound.beep() }
                if panelId != shown { self.showCommandMode(panelId, dock: dock, context: context) }
            } catch {
                guard let self, let context else { return }
                self.presentCommandModeFailure(error, window: context.window)
            }
        }
        return true
    }

    private func showCommandMode(_ panelId: UUID, dock: DockSplitStore, context: MainWindowContext) {
        (context.fileExplorerState ?? fileExplorerState)?.showCommandMode()
        _ = focusRightSidebarInActiveMainWindow(mode: .dock, focusFirstItem: false, preferredWindow: context.window)
        dock.focusPanelFromDockInteraction(panelId, window: context.window)
    }

    /// Gives the chat server the same access to this app that a terminal in it has.
    private static func commandModeEnvironment() -> [String: String] {
        var environment = TerminalController.shared.socketClientCapabilityEnvironment()
        environment["CMUX_SOCKET_PATH"] = TerminalController.shared.activeSocketPath(preferredPath: SocketControlSettings.socketPath())
        environment["CMUX_BUNDLED_CLI_PATH"] = CLIForwardingLaunchRouter.bundledCLIURL()?.path
        return environment
    }

    private func presentCommandModeFailure(_ error: Error, window: NSWindow?) {
        let alert = NSAlert()
        alert.messageText = String(localized: "commandMode.failed.title", defaultValue: "Command Mode couldn’t open")
        if case CommandModeLauncher.Failure.failed(let reason) = error, !reason.isEmpty {
            alert.informativeText = reason
        } else {
            alert.informativeText = String(
                localized: "commandMode.failed.notSetUp",
                defaultValue: "Run “bun run setup” in the orchestrator folder of your Soler checkout, then try again."
            )
        }
        if let window { alert.beginSheetModal(for: window) } else { alert.runModal() }
    }
}
