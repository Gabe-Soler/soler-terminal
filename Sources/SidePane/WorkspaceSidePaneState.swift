import Bonsplit
import Foundation

/// Which pane a workspace uses for links, files and agent changes, and which
/// tab in it is the replaceable preview.
@MainActor
final class WorkspaceSidePaneState {
    /// The pane that last received a side-pane open.
    var paneId: PaneID?

    /// The one tab the next preview replaces, or nil when every tab is kept.
    var previewPanelId: UUID?

    /// The URL each browser tab was opened with, so a link that redirects
    /// still finds its tab the next time it is clicked.
    var openedURLByPanelId: [UUID: URL] = [:]
}

/// Where a side-pane open lands.
enum SidePanePlacement: Equatable {
    /// Open as a tab in this pane.
    case pane(PaneID)
    /// No side pane exists: split this pane to the right.
    case split(PaneID)
}
