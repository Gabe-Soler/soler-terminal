import AppKit
import Foundation

/// The orchestrator chat's tab in a Dock.
extension DockSplitStore {
    /// Found by address, so a tab restored after a restart still counts.
    var commandModePanelId: UUID? {
        panels.first { _, panel in
            if let browser = panel as? BrowserPanel {
                return CommandModeLauncher.isChat(browser.preferredURLStringForOmnibar().flatMap(URL.init(string:)))
            }
            if let deferred = panel as? DeferredBrowserPanel {
                return CommandModeLauncher.isChat(deferred.sessionPanelSnapshot.browser?.urlString.flatMap(URL.init(string:)))
            }
            return false
        }?.key
    }

    var isCommandModePanelSelected: Bool {
        guard let panelId = commandModePanelId,
              let tabId = surfaceId(forPanelId: panelId),
              let paneId = paneId(forPanelId: panelId) else { return false }
        return bonsplitController.selectedTab(inPane: paneId)?.id == tabId
    }

    /// Points the chat's tab at `url`, or adds the tab. A new address means the
    /// chat server restarted, so the old page can't reconnect.
    func openCommandModePanel(url: URL) -> UUID? {
        ensureLoaded()
        if let panelId = commandModePanelId {
            if let browser = panels[panelId] as? BrowserPanel {
                if browser.preferredURLStringForOmnibar() != url.absoluteString { browser.navigate(to: url) }
                return panelId
            }
            _ = closePanel(panelId, force: true, recordsHistory: false)
        }
        guard let pane = bonsplitController.focusedPaneId ?? bonsplitController.allPaneIds.first else { return nil }
        return newSurface(kind: .browser, inPane: pane, url: url, focus: false, chromeVisibility: .chromeless, allowsExternalBrowserFallback: false)
    }
}
