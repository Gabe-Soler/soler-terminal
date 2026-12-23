import AppKit
import Bonsplit
import CmuxPanes
import Foundation

/// Soler: links clicked in a terminal, files from the Explorer and the
/// follow-agent Changes tab all open in one side pane per workspace.
///
/// A preview replaces the previous preview. It is kept once the person
/// double-clicks its tab, pins or moves it, edits the file, or clicks or types
/// in the page.
extension Workspace {
    // MARK: - Placement

    /// Picks the pane for something opened from `panelId`, splitting only when
    /// the workspace has no pane to reuse. Terminals are never covered unless
    /// there is no room for a split.
    func sidePanePlacement(from panelId: UUID) -> SidePanePlacement? {
        guard let source = paneId(forPanelId: panelId) else { return nil }
        if isDocumentPane(source) { return .pane(source) }

        let panes = bonsplitController.allPaneIds
        if let current = sidePane.paneId, current != source, panes.contains(current) {
            return .pane(current)
        }
        let right = preferredRightSideTargetPane(fromPanelId: panelId)
        // tmux owns a mirror's splits, so only its existing panes can be used.
        if isRemoteTmuxMirror { return right.map { .pane($0) } ?? .split(source) }
        if let right, isDocumentPane(right) { return .pane(right) }
        if let documents = panes.first(where: isDocumentPane) { return .pane(documents) }

        if splitSpaceVerdict(splitting: source, orientation: .horizontal) == .noSpace,
           let fallback = right ?? panes.first(where: { $0 != source }) {
            return .pane(fallback)
        }
        return .split(source)
    }

    /// A pane that holds only pages and files, so opening a tab hides no terminal or agent.
    private func isDocumentPane(_ pane: PaneID) -> Bool {
        let tabs = bonsplitController.tabs(inPane: pane)
        return !tabs.isEmpty && tabs.allSatisfy { tab in
            guard let panel = panelIdFromSurfaceId(tab.id).flatMap({ panels[$0] }) else { return false }
            return panel is BrowserPanel || panel is DeferredBrowserPanel
                || panel is FilePreviewPanel || panel is MarkdownPanel || panel is ProjectPanel
        }
    }

    // MARK: - Opening

    /// Opens a page in the side pane, or shows the tab that already has it.
    ///
    /// - Parameters:
    ///   - keep: False opens a preview, which the next preview replaces.
    ///   - focus: False leaves the keyboard where it is.
    @discardableResult
    func openURLInSidePane(_ url: URL, from panelId: UUID, keep: Bool, focus: Bool) -> BrowserPanel? {
        if let existing = browserPanelShowing(url) {
            showInSidePane(existing.id, from: panelId, keep: keep, focus: focus)
            // A local page may have been regenerated since it was opened.
            if url.isFileURL { existing.reload() }
            return existing
        }
        let opened = openInSidePane(from: panelId, keep: keep) { placement, index in
            switch placement {
            case .pane(let pane):
                let focusedId = focusedPanelId
                let hostedView = focusedTerminalInputTarget()?.panel.hostedView
                guard let panel = newBrowserSurface(
                    inPane: pane, url: url, focus: focus, selectWhenNotFocused: true
                ) else { return nil }
                if let index, let tabId = surfaceIdFromPanelId(panel.id) {
                    // Reordering selects the tab and focuses its pane.
                    _ = bonsplitController.reorderTab(tabId, toIndex: index)
                    if !focus {
                        preserveFocusAfterNonFocusSplit(
                            preferredPanelId: focusedId,
                            splitPanelId: panel.id,
                            previousHostedView: hostedView
                        )
                    }
                }
                return panel
            case .split:
                return newBrowserSplit(from: panelId, orientation: .horizontal, url: url, focus: focus)
            }
        } as? BrowserPanel
        if let opened {
            sidePane.openedURLByPanelId = sidePane.openedURLByPanelId.filter { panels[$0.key] != nil }
            sidePane.openedURLByPanelId[opened.id] = url
        }
        return opened
    }

    /// Opens a local file in the side pane, or shows the tab that already has it.
    @discardableResult
    func openFileInSidePane(_ path: String, from panelId: UUID, keep: Bool, focus: Bool) -> (any Panel)? {
        if let existing = filePanelShowing(path) {
            showInSidePane(existing.id, from: panelId, keep: keep, focus: focus)
            return existing
        }
        return openInSidePane(from: panelId, keep: keep) { placement, index in
            switch placement {
            case .pane(let pane):
                return openFileSurfaces(inPane: pane, filePaths: [path], focus: focus, targetIndex: index).first
            case .split(let source):
                if MarkdownPanelFileLinkResolver.isMarkdownFilePath(path) {
                    return newMarkdownSplit(from: panelId, orientation: .horizontal, filePath: path, focus: focus)
                }
                let pathExtension = (path as NSString).pathExtension.lowercased()
                if pathExtension == "xcodeproj" || pathExtension == "xcworkspace" {
                    return openFileSurfaces(inPane: source, filePaths: [path], focus: focus).first
                }
                return splitPaneWithFilePreview(
                    targetPane: source, orientation: .horizontal, insertFirst: false, filePath: path, focus: focus
                )
            }
        }
    }

    /// Opens a new file tab even when the file is already open, for views such
    /// as a commit's diff. It takes the place of `replacedId` when that tab is
    /// in the side pane.
    func openNewFilePreviewInSidePane(_ path: String, from panelId: UUID, replacing replacedId: UUID?) -> FilePreviewPanel? {
        var closesReplaced = false
        let opened = openInSidePane(from: panelId, keep: true) { placement, _ in
            switch placement {
            case .pane(let pane):
                let index = replacedId.flatMap { surfaceIdFromPanelId($0) }.flatMap { tabId in
                    bonsplitController.tabs(inPane: pane).firstIndex { $0.id == tabId }
                }
                closesReplaced = index != nil
                return newFilePreviewSurface(
                    inPane: pane, filePath: path, focus: true, targetIndex: index.map { $0 + 1 }
                )
            case .split(let source):
                return splitPaneWithFilePreview(
                    targetPane: source, orientation: .horizontal, insertFirst: false, filePath: path
                )
            }
        } as? FilePreviewPanel
        if opened != nil, closesReplaced, let replacedId { _ = closePanel(replacedId, force: true) }
        return opened
    }

    /// Places a tab the person didn't ask for, such as an agent's Changes tab:
    /// it never covers the tab they are looking at in an existing side pane.
    func openFilePreviewInSidePaneBackground(_ path: String, from panelId: UUID) -> FilePreviewPanel? {
        guard let placement = sidePanePlacement(from: panelId) else { return nil }
        switch placement {
        case .split(let source):
            let panel = splitPaneWithFilePreview(
                targetPane: source, orientation: .horizontal, insertFirst: false, filePath: path, focus: false
            )
            sidePane.paneId = panel.flatMap { paneId(forPanelId: $0.id) }
            return panel
        case .pane(let pane):
            let shown = bonsplitController.selectedTab(inPane: pane).flatMap { panelIdFromSurfaceId($0.id) }
            guard let panel = newFilePreviewSurface(inPane: pane, filePath: path, focus: false) else { return nil }
            sidePane.paneId = pane
            if let shown { revealWithoutFocus(shown) }
            return panel
        }
    }

    /// Brings a tab the person didn't ask for to the front of its pane, unless
    /// that would cover a terminal or the tab they are typing in.
    ///
    /// - Returns: Whether the tab is now showing.
    func revealInSidePaneIfUnattended(_ panelId: UUID) -> Bool {
        guard let pane = paneId(forPanelId: panelId) else { return false }
        if bonsplitController.selectedTab(inPane: pane)?.id == surfaceIdFromPanelId(panelId) { return true }
        guard isDocumentPane(pane), focusedPanelId.flatMap({ paneId(forPanelId: $0) }) != pane else { return false }
        revealWithoutFocus(panelId)
        return true
    }

    /// Runs one open through the placement and preview-replacement rules.
    private func openInSidePane(
        from panelId: UUID,
        keep: Bool,
        open: (SidePanePlacement, Int?) -> (any Panel)?
    ) -> (any Panel)? {
        guard !isRetiredFromOwningTabManager,
              let placement = sidePanePlacement(from: panelId) else { return nil }
        // A zoomed pane would hide what was just opened.
        _ = clearSplitZoom()

        var replacedId: UUID?
        var index: Int?
        if !keep, case .pane(let pane) = placement, let previewId = replaceablePreviewPanelId(in: pane) {
            replacedId = previewId
            index = surfaceIdFromPanelId(previewId).flatMap { tabId in
                bonsplitController.tabs(inPane: pane).firstIndex { $0.id == tabId }
            }.map { $0 + 1 }
        }
        guard let panel = open(placement, index) else { return nil }
        sidePane.paneId = paneId(forPanelId: panel.id)

        if !keep {
            // Close the old preview after the new tab exists; closing a pane's
            // only tab would close the pane.
            if let previousId = sidePane.previewPanelId { keepSidePanePreview(previousId) }
            if let replacedId { _ = closePanel(replacedId, force: true) }
            markSidePanePreview(panel)
        }
        return panel
    }

    // MARK: - Existing tabs

    private func browserPanelShowing(_ url: URL) -> BrowserPanel? {
        panels.values.lazy.compactMap { $0 as? BrowserPanel }.first { panel in
            if panel.currentURL == url { return true }
            // Redirected, but the person hasn't gone anywhere else in it.
            return sidePane.openedURLByPanelId[panel.id] == url && !panel.canGoBack
        }
    }

    private func filePanelShowing(_ path: String) -> (any Panel)? {
        let canonical = (path as NSString).resolvingSymlinksInPath
        return panels.values.first { panel in
            let candidate: String
            switch panel {
            case let markdown as MarkdownPanel:
                candidate = markdown.filePath
            case let file as FilePreviewPanel where file.agentChanges == nil && file.agentLiveDiff == nil:
                candidate = file.filePath
            default:
                return false
            }
            return (candidate as NSString).resolvingSymlinksInPath == canonical
        }
    }

    private func showInSidePane(_ panelId: UUID, from sourcePanelId: UUID, keep: Bool, focus: Bool) {
        if keep { keepSidePanePreview(panelId) }
        // A tab in the clicked terminal's own pane can only be shown by leaving the terminal.
        if focus || paneId(forPanelId: panelId) == paneId(forPanelId: sourcePanelId) {
            _ = clearSplitZoom()
            focusPanel(panelId)
        } else {
            _ = clearSplitZoom()
            revealWithoutFocus(panelId)
        }
    }

    /// Selects a tab in its own pane while the keyboard stays where it is.
    private func revealWithoutFocus(_ panelId: UUID) {
        guard let tabId = surfaceIdFromPanelId(panelId),
              let pane = paneId(forPanelId: panelId),
              bonsplitController.selectedTab(inPane: pane)?.id != tabId else { return }
        let focusedId = focusedPanelId
        let hostedView = focusedTerminalInputTarget()?.panel.hostedView
        bonsplitController.selectTab(tabId)
        preserveFocusAfterNonFocusSplit(
            preferredPanelId: focusedId,
            splitPanelId: panelId,
            previousHostedView: hostedView
        )
    }

    // MARK: - Preview

    func isSidePanePreview(_ panelId: UUID) -> Bool {
        sidePane.previewPanelId == panelId
    }

    /// Makes a preview a normal tab. Returns false when it wasn't the preview.
    @discardableResult
    func keepSidePanePreview(_ panelId: UUID) -> Bool {
        guard isSidePanePreview(panelId) else { return false }
        sidePane.previewPanelId = nil
        (panels[panelId] as? BrowserPanel)?.onUserInteraction = nil
        refreshSidePaneTabTitle(panelId)
        return true
    }

    private func markSidePanePreview(_ panel: any Panel) {
        sidePane.previewPanelId = panel.id
        let panelId = panel.id
        (panel as? BrowserPanel)?.onUserInteraction = { [weak self] in
            _ = self?.keepSidePanePreview(panelId)
        }
        refreshSidePaneTabTitle(panelId)
    }

    /// The preview in `pane`, if replacing it would lose nothing.
    private func replaceablePreviewPanelId(in pane: PaneID) -> UUID? {
        guard let previewId = sidePane.previewPanelId,
              let panel = panels[previewId],
              !panel.isDirty,
              !pinnedPanelIds.contains(previewId),
              (panel as? BrowserPanel)?.canGoBack != true,
              paneId(forPanelId: previewId) == pane else { return nil }
        return previewId
    }

    private func refreshSidePaneTabTitle(_ panelId: UUID) {
        guard let panel = panels[panelId], let tabId = surfaceIdFromPanelId(panelId) else { return }
        bonsplitController.updateTab(
            tabId,
            title: resolvedPanelTitle(panelId: panelId, fallback: panelTitles[panelId] ?? panel.displayTitle)
        )
    }
}
