import Bonsplit
import Foundation

/// Follow-agent mode: every file an agent adds, edits or deletes is listed in
/// one "Changes" tab beside the agent's terminal, with +/- counts and a live,
/// collapsible diff per file. One tab per workspace, however many files the
/// agent touches. Keyboard focus never moves, so typing to the agent is never
/// interrupted.
@MainActor
enum ExplorerFollowAgent {
    static func enqueue(
        path: String,
        agent: String,
        workspace: Workspace,
        agentPanelId: UUID?,
        state: ExplorerColumnState
    ) {
        guard state.followAgent, state.isVisible else { return }
        var isDirectory: ObjCBool = false
        if FileManager.default.fileExists(atPath: path, isDirectory: &isDirectory), isDirectory.boolValue { return }

        let changes = changesModel(for: workspace, state: state)
        changes.track(path: path, agent: agent)

        // Only open the tab in the workspace the person is looking at; never switch views.
        if changesPanel(in: workspace, state: state) == nil,
           workspace.owningTabManager?.selectedTabId == workspace.id {
            openChangesPanel(changes, in: workspace, agentPanelId: agentPanelId, state: state)
        }
        if let store = state.attachedStore, store.workspaceRootIdentity == workspace.id {
            Task { _ = await store.reveal(path: path) }
        }
    }

    /// The workspace's list, kept even when its tab is closed so reopening it
    /// shows everything the agent has changed so far.
    private static func changesModel(for workspace: Workspace, state: ExplorerColumnState) -> AgentChangesModel {
        if let existing = state.followChangesByWorkspace[workspace.id] { return existing }
        let model = AgentChangesModel(rootPath: workspace.currentDirectory)
        model.openFile = { [weak workspace, weak state] path in
            guard let workspace, let state else { return }
            let pane = state.followChangesPanelIdByWorkspace[workspace.id]
                .flatMap { workspace.paneId(forPanelId: $0) }
                ?? workspace.focusedPanelId.flatMap { workspace.paneId(forPanelId: $0) }
            guard let pane else { return }
            ExplorerFileOpenCoordinator(state: state).open(path: path, workspace: workspace, pane: pane, pin: true, focus: true)
        }
        state.followChangesByWorkspace[workspace.id] = model
        return model
    }

    private static func changesPanel(in workspace: Workspace, state: ExplorerColumnState) -> FilePreviewPanel? {
        guard let id = state.followChangesPanelIdByWorkspace[workspace.id],
              let panel = workspace.panels[id] as? FilePreviewPanel,
              panel.agentChanges != nil else { return nil }
        return panel
    }

    /// Splits the agent's terminal and opens the Changes tab beside it, without taking focus.
    private static func openChangesPanel(
        _ changes: AgentChangesModel,
        in workspace: Workspace,
        agentPanelId: UUID?,
        state: ExplorerColumnState
    ) {
        let sourcePanelId = agentPanelId.flatMap { workspace.panels[$0] != nil ? $0 : nil }
            ?? workspace.focusedPanelId
        guard let sourcePane = sourcePanelId.flatMap({ workspace.paneId(forPanelId: $0) }),
              let panel = workspace.splitPaneWithFilePreview(
                  targetPane: sourcePane, orientation: .horizontal, insertFirst: false,
                  filePath: changes.rootPath, focus: false
              ) else { return }
        panel.showAgentChanges(changes)
        state.followChangesPanelIdByWorkspace[workspace.id] = panel.id
    }
}
