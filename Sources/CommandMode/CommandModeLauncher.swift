import Foundation

/// Gets the address of the orchestrator chat, starting its server if needed.
///
/// `bun run setup` in `orchestrator/` writes the launcher this runs, because
/// only that checkout knows where its code and tools are.
struct CommandModeLauncher: Sendable {
    enum Failure: Error, Equatable {
        case notSetUp
        /// What the launcher printed about why it couldn't start.
        case failed(String)
    }

    let launcherURL: URL

    init(environment: [String: String] = ProcessInfo.processInfo.environment) {
        let home = environment["SOLER_ORCHESTRATOR_HOME"].flatMap { $0.isEmpty ? nil : URL(fileURLWithPath: $0) }
            ?? FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".config/soler/orchestrator")
        launcherURL = home.appendingPathComponent("open-chat")
    }

    /// Whether `url` is the orchestrator chat, whichever server and token it came from.
    static func isChat(_ url: URL?) -> Bool {
        guard let url else { return false }
        return url.scheme == "http" && url.host == "127.0.0.1" && url.path.hasSuffix("/s/orchestrator")
    }

    func chatURL(environment: [String: String]) async throws -> URL {
        guard FileManager.default.isExecutableFile(atPath: launcherURL.path) else { throw Failure.notSetUp }
        let process = Process()
        process.executableURL = launcherURL
        process.environment = ProcessInfo.processInfo.environment.merging(environment) { _, new in new }
        process.standardInput = FileHandle.nullDevice
        let output = Pipe(), errors = Pipe()
        process.standardOutput = output
        process.standardError = errors
        let status: Int32 = try await withCheckedThrowingContinuation { continuation in
            process.terminationHandler = { continuation.resume(returning: $0.terminationStatus) }
            do { try process.run() } catch {
                process.terminationHandler = nil
                continuation.resume(throwing: Failure.failed(error.localizedDescription))
            }
        }
        // The launcher prints one line, so the pipes can't fill up before it exits.
        let text = Self.text(output)
        guard status == 0, let url = URL(string: text), Self.isChat(url) else {
            throw Failure.failed(Self.text(errors))
        }
        return url
    }

    private static func text(_ pipe: Pipe) -> String {
        String(decoding: pipe.fileHandleForReading.availableData, as: UTF8.self)
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }
}
