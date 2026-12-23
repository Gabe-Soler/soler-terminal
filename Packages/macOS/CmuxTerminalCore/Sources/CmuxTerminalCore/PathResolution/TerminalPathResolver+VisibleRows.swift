import Foundation

extension TerminalPathResolver {
    /// Resolves the path under a cell of the visible terminal rows.
    ///
    /// - Parameters:
    ///   - lines: The visible rows, top to bottom.
    ///   - row: The zero-based row under the cursor.
    ///   - column: The zero-based column under the cursor.
    ///   - cwd: The surface's working directory.
    ///   - recentPaths: Absolute paths agents edited here, newest first.
    /// - Returns: The token plus its resolved path, or `nil`.
    public func resolveVisiblePath(
        lines: [String],
        row: Int,
        column: Int,
        cwd: String,
        recentPaths: [String] = []
    ) -> (rawToken: String, path: String)? {
        guard lines.indices.contains(row) else { return nil }
        return resolveVisibleLinePath(lines[row], column: column, cwd: cwd)
    }
}
