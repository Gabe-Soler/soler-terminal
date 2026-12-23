import Foundation

if CommandLine.arguments.contains("--measure") {
    try await measure()
} else {
    VoiceTestApp.main()
}
