import AppKit
import SwiftUI

/// Follow-agent mode's single "Changes" tab: one row per file the agent added,
/// modified or deleted, with +/- counts. Clicking a row shows that file's
/// changed lines (with a little context) underneath it.
struct AgentChangesView: View {
    @ObservedObject var model: AgentChangesModel
    let foregroundColor: NSColor
    let backgroundColor: NSColor

    static let addedTint = Color(nsColor: .systemGreen)
    static let removedTint = Color(nsColor: .systemRed)
    static let modifiedTint = Color(nsColor: .systemOrange)
    /// Unchanged lines shown around each change.
    static let contextLines = 3

    var body: some View {
        let summaries = model.summaries
        VStack(spacing: 0) {
            summaryBar(summaries)
            Divider()
            if summaries.isEmpty {
                emptyState
            } else {
                ScrollView(.vertical) {
                    LazyVStack(alignment: .leading, spacing: 0) {
                        ForEach(summaries, id: \.path) { summary in
                            AgentChangeFileSection(
                                summary: summary,
                                model: model,
                                foregroundColor: foregroundColor
                            )
                        }
                    }
                    .padding(.vertical, 4)
                }
            }
        }
        .background(Color(nsColor: backgroundColor))
    }

    private func summaryBar(_ summaries: [AgentChangeSummary]) -> some View {
        let totals = AgentChangeList.totals(summaries)
        return HStack(spacing: 10) {
            Image(systemName: "eye.fill")
                .foregroundStyle(Color.accentColor)
            Text(title)
                .foregroundStyle(Color(nsColor: foregroundColor))
            Spacer(minLength: 8)
            if totals.files > 0 {
                Text(verbatim: "+\(totals.added)").foregroundStyle(Self.addedTint)
                Text(verbatim: "−\(totals.removed)").foregroundStyle(Self.removedTint)
                Button(String(localized: "agentChanges.clear", defaultValue: "Clear")) {
                    model.clear()
                }
                .buttonStyle(.borderless)
                .help(String(localized: "agentChanges.clear.help", defaultValue: "Clear the list. Files the agent edits next will appear again."))
            }
        }
        .font(.system(size: 11, weight: .medium).monospacedDigit())
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
    }

    private var title: String {
        guard !model.agent.isEmpty else {
            return String(localized: "agentChanges.title", defaultValue: "Changes")
        }
        return String(
            format: String(localized: "agentChanges.summary", defaultValue: "Changes by %@"),
            model.agent
        )
    }

    private var emptyState: some View {
        VStack(spacing: 8) {
            Image(systemName: "eye")
                .font(.system(size: 22))
                .foregroundStyle(.secondary)
            Text(String(localized: "agentChanges.empty", defaultValue: "Files the agent changes will appear here."))
                .font(.system(size: 12))
                .foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

/// One file in the changes list: its header row and, when expanded, its hunks.
private struct AgentChangeFileSection: View {
    let summary: AgentChangeSummary
    @ObservedObject var model: AgentChangesModel
    let foregroundColor: NSColor
    @State private var isHovered = false

    var body: some View {
        let expanded = model.isExpanded(summary.path)
        VStack(alignment: .leading, spacing: 0) {
            header(expanded: expanded)
            if expanded, let file = model.model(for: summary.path) {
                AgentChangeHunksView(model: file, foregroundColor: foregroundColor)
                    .padding(.bottom, 6)
            }
        }
    }

    private func header(expanded: Bool) -> some View {
        let display = AgentChangeList.displayPath(summary.path, root: model.rootPath)
        let name = (display as NSString).lastPathComponent
        let folder = (display as NSString).deletingLastPathComponent
        return HStack(spacing: 8) {
            Image(systemName: expanded ? "chevron.down" : "chevron.right")
                .font(.system(size: 9, weight: .semibold))
                .foregroundStyle(.secondary)
                .frame(width: 10)
            kindIcon
            Text(verbatim: name)
                .foregroundStyle(Color(nsColor: foregroundColor))
                .strikethrough(summary.kind == .deleted, color: AgentChangesView.removedTint.opacity(0.7))
                .lineLimit(1)
            if !folder.isEmpty {
                Text(verbatim: folder)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                    .truncationMode(.head)
            }
            Spacer(minLength: 8)
            Text(verbatim: "+\(summary.added)")
                .foregroundStyle(AgentChangesView.addedTint)
                .opacity(summary.added == 0 ? 0.4 : 1)
            Text(verbatim: "−\(summary.removed)")
                .foregroundStyle(AgentChangesView.removedTint)
                .opacity(summary.removed == 0 ? 0.4 : 1)
            if summary.kind != .deleted {
                Button {
                    model.openFile?(summary.path)
                } label: {
                    Image(systemName: "arrow.up.forward.square")
                }
                .buttonStyle(.borderless)
                .opacity(isHovered ? 1 : 0)
                .help(String(localized: "agentChanges.openFile", defaultValue: "Open File"))
                .accessibilityLabel(String(localized: "agentChanges.openFile", defaultValue: "Open File"))
            }
        }
        .font(.system(size: 12).monospacedDigit())
        .padding(.horizontal, 10)
        .padding(.vertical, 5)
        .background(isHovered ? Color.primary.opacity(0.06) : Color.clear)
        .contentShape(Rectangle())
        .onHover { isHovered = $0 }
        .onTapGesture { model.toggleExpanded(summary.path) }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
    }

    private var kindIcon: some View {
        let (symbol, tint, label): (String, Color, String) = switch summary.kind {
        case .added:
            ("plus.square.fill", AgentChangesView.addedTint,
             String(localized: "agentChanges.kind.added", defaultValue: "Added"))
        case .modified:
            ("pencil.circle.fill", AgentChangesView.modifiedTint,
             String(localized: "agentChanges.kind.modified", defaultValue: "Modified"))
        case .deleted:
            ("minus.square.fill", AgentChangesView.removedTint,
             String(localized: "agentChanges.kind.deleted", defaultValue: "Deleted"))
        }
        return Image(systemName: symbol)
            .font(.system(size: 11))
            .foregroundStyle(tint)
            .help(label)
            .accessibilityLabel(label)
    }
}

/// A file's changed lines with ``AgentChangesView/contextLines`` of context,
/// unchanged runs collapsed. Lines the latest edit added fade in as they land.
private struct AgentChangeHunksView: View {
    @ObservedObject var model: AgentLiveDiffModel
    let foregroundColor: NSColor

    var body: some View {
        if let notice = model.notice {
            Text(notice)
                .font(.system(size: 11))
                .foregroundStyle(.secondary)
                .padding(.horizontal, 28)
                .padding(.vertical, 6)
        } else {
            let visibleRows = model.rows.filter { !model.hiddenIds.contains($0.id) }
            let items = LiveDiffHunks.items(rows: visibleRows, context: AgentChangesView.contextLines)
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                    switch item {
                    case .row(let row):
                        rowView(row).transition(.opacity)
                    case .gap(let hidden):
                        gapView(hidden)
                    }
                }
            }
            .padding(.leading, 18)
            .padding(.trailing, 6)
        }
    }

    private func rowView(_ row: LiveDiffRow) -> some View {
        let tint: Color? = switch row.kind {
        case .unchanged: nil
        case .added: AgentChangesView.addedTint
        case .removed: AgentChangesView.removedTint
        }
        let highlighted = model.highlightedIds.contains(row.id)
        return HStack(alignment: .firstTextBaseline, spacing: 0) {
            Text(verbatim: (row.newNumber ?? row.oldNumber).map(String.init) ?? "")
                .font(.system(size: 10, design: .monospaced))
                .foregroundStyle(.secondary)
                .frame(width: 40, alignment: .trailing)
                .padding(.trailing, 6)
            Text(verbatim: row.kind == .added ? "+" : row.kind == .removed ? "−" : " ")
                .frame(width: 14)
                .foregroundStyle(tint ?? .secondary)
            Text(verbatim: row.text.isEmpty ? " " : row.text)
                .foregroundStyle(Color(nsColor: foregroundColor).opacity(row.kind == .removed ? 0.75 : 1))
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
        .font(.system(size: 12, design: .monospaced))
        .padding(.vertical, 1)
        .background((tint ?? .clear).opacity(highlighted ? 0.34 : 0.14))
        .overlay(alignment: .leading) {
            if let tint { Rectangle().fill(tint).frame(width: 3) }
        }
    }

    private func gapView(_ hidden: Int) -> some View {
        HStack(spacing: 6) {
            Image(systemName: "ellipsis")
            Text(verbatim: "\(hidden)")
        }
        .font(.system(size: 10).monospacedDigit())
        .foregroundStyle(.secondary)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.leading, 24)
        .padding(.vertical, 3)
        .background(Color.primary.opacity(0.04))
    }
}
