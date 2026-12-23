import Foundation

/// One Claude Code chat with no tools, kept running so each reply starts quickly.
@MainActor final class Brain {
    private var process: Process?
    private var input: FileHandle?
    private var reply: AsyncStream<String>.Continuation?
    /// Results still to come from replies that were stopped, whose text is ignored.
    private var stale = 0
    var onExit: () -> Void = {}

    struct NotFound: LocalizedError { var errorDescription: String? { "Claude Code wasn't found. Check that `claude` works in a terminal." } }

    func start(model: String, effort: String) throws {
        let home = FileManager.default.homeDirectoryForCurrentUser
        let places = [".local/bin/claude", ".claude/local/claude"].map { home.appending(path: $0).path } + ["/opt/homebrew/bin/claude", "/usr/local/bin/claude"]
        guard let claude = places.first(where: FileManager.default.isExecutableFile) else { throw NotFound() }
        // An empty folder of its own, so it picks up no project's settings.
        let folder = URL.applicationSupportDirectory.appending(path: "Soler Voice Test/chat")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let process = Process(), stdin = Pipe(), stdout = Pipe()
        process.executableURL = URL(filePath: claude)
        process.arguments = [
            "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages",
            "--system-prompt", Self.role, "--strict-mcp-config", "--setting-sources", "project", "--tools", "", "--model", model,
        ] + (effort.isEmpty ? [] : ["--effort", effort])
        process.currentDirectoryURL = folder
        // Always the user's Claude plan, never an API key.
        process.environment = ProcessInfo.processInfo.environment.filter { !$0.key.hasPrefix("CLAUDE") && !$0.key.hasPrefix("ANTHROPIC") }
        process.standardInput = stdin
        process.standardOutput = stdout
        process.standardError = FileHandle.nullDevice
        process.terminationHandler = { [weak self] ended in Task { @MainActor in self?.ended(ended) } }
        try process.run()
        self.process = process
        input = stdin.fileHandleForWriting
        let output = stdout.fileHandleForReading
        Task { [weak self] in
            for try await line in output.bytes.lines { self?.read(line) }
        }
    }

    /// The reply's text as it's written. Asking again stops the previous reply.
    func ask(_ text: String) -> AsyncStream<String> {
        stop()
        let (stream, continuation) = AsyncStream.makeStream(of: String.self)
        reply = continuation
        send(["type": "user", "message": ["role": "user", "content": text]])
        return stream
    }

    func stop() {
        guard let reply else { return }
        reply.finish()
        self.reply = nil
        stale += 1
        send(["type": "control_request", "request_id": UUID().uuidString, "request": ["subtype": "interrupt"]])
    }

    func quit() {
        process?.terminationHandler = nil
        process?.terminate()
        process = nil
        reply?.finish()
        reply = nil
        stale = 0
    }

    private func ended(_ ended: Process) {
        guard ended === process else { return }
        quit()
        onExit()
    }

    private func send(_ message: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: message) else { return }
        try? input?.write(contentsOf: data + Data("\n".utf8))
    }

    private func read(_ line: String) {
        guard let message = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any] else { return }
        if message["type"] as? String == "result" {
            if stale > 0 { stale -= 1; return }
            reply?.finish()
            reply = nil
        } else if stale == 0, let event = message["event"] as? [String: Any], let delta = event["delta"] as? [String: Any], let text = delta["text"] as? String {
            reply?.yield(text)
        }
    }

    private static let role = """
    You are the one person the user talks to about all their projects. This is a spoken conversation: what you write is read aloud. \
    Talk like a sharp colleague, in short, plain sentences with no markdown, lists, code or file paths. Usually one to three sentences. \
    Start with a short first sentence. Give real opinions and disagree when you have a reason. \
    Their words come from speech recognition, so read past small mistakes. \
    This is a test of the voice. You have no tools here, so you can't look at projects or start work. If asked to, say so briefly.
    """
}
