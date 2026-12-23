import Bonsplit
import Foundation

/// Follow-agent mode: every file an agent adds, edits or deletes is listed in
/// one "Changes" tab beside the agent's terminal, with +/- counts and a live,
/// collapsible diff per file. One tab per workspace, however many files the
/// agent touches. The tab comes forward at an agent's first edit of a turn, and
/// then stays wherever the person leaves it. Keyboard focus never moves, so
/// typing to the agent is never interrupted.
@MainActor
enum ExplorerFollowAgent {
    struct AgentKey: Hashable {
        let workspaceId: UUID
        let panelId: UUID?
    }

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
        if workspace.owningTabManager?.selectedTabId == workspace.id {
            if changesPanel(in: workspace, state: state) == nil {
                openChangesPanel(changes, in: workspace, agentPanelId: agentPanelId, state: state)
            }
            let key = AgentKey(workspaceId: workspace.id, panelId: agentPanelId)
            if !state.followAgentsShownThisTurn.contains(key),
               let panel = changesPanel(in: workspace, state: state),
               workspace.revealInSidePaneIfUnattended(panel.id) {
                state.followAgentsShownThisTurn.insert(key)
            }
        }
        if let store = state.attachedStore, store.workspaceRootIdentity == workspace.id {
            Task { _ = await store.reveal(path: path) }
        }
    }

    /// Call when a person sends the agent a prompt: its next edit may bring
    /// the Changes tab forward again.
    static func turnStarted(workspaceId: UUID, agentPanelId: UUID?, state: ExplorerColumnState) {
        state.followAgentsShownThisTurn.remove(AgentKey(workspaceId: workspaceId, panelId: agentPanelId))
    }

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

    /// Adds the Changes tab to the workspace's side pane without taking focus.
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
