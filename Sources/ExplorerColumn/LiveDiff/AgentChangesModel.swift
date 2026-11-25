import Combine
import Foundation

/// Follow-agent mode's single "Changes" tab for one workspace: every file an
/// agent added, modified or deleted, each with its own live diff.
///
/// Each file keeps a working-tree ``AgentLiveDiffModel`` that watches it on
/// disk, so counts and diffs stay current between agent edits. Until the person
/// expands or collapses a file themselves, the file edited most recently is the
/// one shown expanded, so the tab follows the agent on its own.
@MainActor
final class AgentChangesModel: ObservableObject {
    /// The workspace folder; paths are listed relative to it.
    let rootPath: String
    @Published private(set) var agent = ""
    @Published private(set) var files: [AgentLiveDiffModel] = []
    @Published private(set) var expandedPaths: Set<String> = []
    /// Set once the person expands or collapses a file; auto-follow stops then.
    @Published private(set) var userChoseExpansion = false

    /// Opens a file in a normal editor tab (set by the follow-agent coordinator).
    var openFile: ((String) -> Void)?

    private var fileObservers: [String: AnyCancellable] = [:]

    init(rootPath: String) {
        self.rootPath = rootPath
    }

    /// Records an agent edit to `path`, adding the file to the list if new.
    func track(path: String, agent: String) {
        self.agent = agent
        if let existing = model(for: path) {
            existing.lastEditAt = Date()
            existing.refresh()
        } else {
            let file = AgentLiveDiffModel(filePath: path, agent: agent)
            files.append(file)
            // Re-render the list when a file's counts or rows change.
            fileObservers[path] = file.objectWillChange.sink { [weak self] _ in
                self?.objectWillChange.send()
            }
        }
        if !userChoseExpansion {
            expandedPaths = [path]
        }
    }

    /// The listed files, newest edit first, without ones that have nothing to show.
    var summaries: [AgentChangeSummary] {
        AgentChangeList.visible(files.map {
            AgentChangeSummary(
                path: $0.filePath,
                kind: $0.changeKind,
                added: $0.addedCount,
                removed: $0.removedCount,
                lastEditAt: $0.lastEditAt
            )
        })
    }

    func model(for path: String) -> AgentLiveDiffModel? {
        files.first { $0.filePath == path }
    }

    func isExpanded(_ path: String) -> Bool {
        expandedPaths.contains(path)
    }

    func toggleExpanded(_ path: String) {
        userChoseExpansion = true
        if expandedPaths.contains(path) {
            expandedPaths.remove(path)
        } else {
            expandedPaths.insert(path)
        }
    }

    /// Empties the list. Files the agent edits next appear again.
    func clear() {
        for file in files { file.stop() }
        files = []
        fileObservers = [:]
        expandedPaths = []
        userChoseExpansion = false
    }

    func stop() {
        for file in files { file.stop() }
    }
}
