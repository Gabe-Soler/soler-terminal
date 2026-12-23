import Testing
@testable import VoiceTest

@Test(arguments: ["Yes.", "Can you hear me?", "Stop!", "Fix the menu. Then the footer."]) func completeSentencesEndTheTurn(said: String) {
    #expect(Ears.soundsFinished(said))
}

@Test(arguments: ["", "I was thinking we could", "I want dark mode, but.", "Well...", "Ask the website worker to."]) func trailingOffDoesNot(said: String) {
    #expect(!Ears.soundsFinished(said))
}
