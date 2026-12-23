import Foundation

/// What the right sidebar looked like before the chat took it over, so hiding
/// the chat puts it back.
struct CommandModePresentation: Equatable {
    static let widthKey = "commandMode.width"
    static let defaultWidth: CGFloat = 400

    let wasVisible: Bool
    let mode: RightSidebarMode
    let width: CGFloat
}

extension FileExplorerState {
    func showCommandMode(defaults: UserDefaults = .standard) {
        if commandModePresentation == nil {
            commandModePresentation = CommandModePresentation(wasVisible: isVisible, mode: mode, width: width)
            let saved = defaults.double(forKey: CommandModePresentation.widthKey)
            width = saved > 0 ? CGFloat(saved) : max(width, CommandModePresentation.defaultWidth)
        }
        mode = .dock
        setVisible(true)
    }

    /// Hides the sidebar, or returns it to the tab that was open before the chat.
    func hideCommandMode(defaults: UserDefaults = .standard) {
        guard let before = commandModePresentation else { return setVisible(false) }
        commandModePresentation = nil
        defaults.set(Double(width), forKey: CommandModePresentation.widthKey)
        width = before.width
        mode = before.mode
        setVisible(before.wasVisible && before.mode != .dock)
    }
}
