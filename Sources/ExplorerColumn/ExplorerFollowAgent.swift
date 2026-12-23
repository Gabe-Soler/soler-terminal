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

    /// Call when a person sends the agent a prompt.
    static func turnStarted(workspaceId: UUID, agentPanelId: UUID?, state: ExplorerColumnState) {}

    /// The workspace's list, kept even when its tab is closed so reopening it
    /// shows everything the agent has changed so far.
    private static func changesModel(for workspace: Workspace, state: ExplorerColumnState) -> AgentChangesModel {
        if let existing = state.followChangesByWorkspace[workspace.id] { return existing }
        let model = AgentChangesModel(rootPath: workspace.currentDirectory)
        model.openFile = { [weak workspace, weak state] path in
            guard let workspace, let state else { return }
            let source = state.followChangesPanelIdByWorkspace[workspace.id]
                .flatMap { workspace.panels[$0] != nil ? $0 : nil }
                ?? workspace.focusedPanelId
            guard let source else { return }
            ExplorerFileOpenCoordinator(state: state).open(path: path, workspace: workspace, from: source, pin: true, focus: true)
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

    /// Opens the Changes tab in the workspace's side pane without taking focus
    /// or covering the tab being read there.
    private static func openChangesPanel(
        _ changes: AgentChangesModel,
        in workspace: Workspace,
        agentPanelId: UUID?,
        state: ExplorerColumnState
    ) {
        let sourcePanelId = agentPanelId.flatMap { workspace.panels[$0] != nil ? $0 : nil }
            ?? workspace.focusedPanelId
        guard let sourcePanelId,
              let panel = workspace.openFilePreviewInSidePaneBackground(changes.rootPath, from: sourcePanelId)
        else { return }
        panel.showAgentChanges(changes)
        state.followChangesPanelIdByWorkspace[workspace.id] = panel.id
    }
}
