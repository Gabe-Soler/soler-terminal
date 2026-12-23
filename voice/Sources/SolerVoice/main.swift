import Foundation

if CommandLine.arguments.contains("--measure") {
    try await measure()
} else if CommandLine.arguments.contains("--helper") {
    let recording = CommandLine.arguments.firstIndex(of: "--recording").map { CommandLine.arguments[$0 + 1] }
    await Helper().run(recording: recording.map { URL(filePath: $0) })
} else {
    SolerVoiceApp.main()
}
