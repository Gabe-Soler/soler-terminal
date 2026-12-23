import CmuxGit
import Foundation

/// VS Code-style preview tabs for files opened from the Explorer column.
///
/// Files open in the workspace's side pane (`Workspace+SidePane`), beside the
/// terminal rather than over it. A single click replaces the workspace's one
/// preview tab; a double click keeps the file open.
@MainActor
struct ExplorerFileOpenCoordinator {
    let state: ExplorerColumnState

    /// Opens a local file. Returns false when nothing could be opened.
    ///
    /// - Parameter focus: Move the keyboard to the file. Clicks in the column
    ///   pass true; agent opens default to false so they never interrupt typing.
    @discardableResult
    func open(path: String, workspace: Workspace, from panelId: UUID, pin: Bool, focus: Bool) -> Bool {
        workspace.openFileInSidePane(path, from: panelId, keep: pin, focus: focus) != nil
    }

    /// Opens one file's change in a commit as a red/green diff tab. Like a
    /// preview, the next commit file clicked replaces it in place.
    @discardableResult
    func openCommitDiff(
        repositoryRoot: URL,
        commit: GitCommit,
        change: GitCommitFileChange,
        workspace: Workspace,
        from panelId: UUID
    ) -> Bool {
        let path = repositoryRoot.appendingPathComponent(change.path).path
        // Always a new tab: never take over a tab showing the file itself.
        guard let panel = workspace.openNewFilePreviewInSidePane(
            path, from: panelId, replacing: state.commitDiffPanelIdByWorkspace[workspace.id]
        ) else { return false }
        panel.agentLiveDiff = AgentLiveDiffModel(
            filePath: path,
            source: .commit(
                repositoryRoot: repositoryRoot,
                sha: commit.sha,
                parentSHA: commit.parents.first,
                path: change.path,
                oldPath: change.oldPath
            )
        )
        state.commitDiffPanelIdByWorkspace[workspace.id] = panel.id
        return true
    }
}
