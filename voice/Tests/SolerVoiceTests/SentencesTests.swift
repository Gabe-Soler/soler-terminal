import Testing
@testable import SolerVoice

private func split(_ text: String, by size: Int) -> [String] {
    var sentences = Sentences(), out: [String] = [], rest = Substring(text)
    while !rest.isEmpty { out += sentences.add(String(rest.prefix(size))); rest = rest.dropFirst(size) }
    return out + [sentences.finish()].compactMap { $0 }
}

@Test(arguments: [1, 3, 1000]) func splitsTheSameHoweverTheTextArrives(size: Int) {
    #expect(split("It's done. Version 3.5 is live! \"Really?\" Yes, e.g. the menu.", by: size) == ["It's done.", "Version 3.5 is live!", "\"Really?\"", "Yes, e.g. the menu."])
}

@Test func theFirstSentenceIsReadyBeforeTheSecondFinishes() {
    var sentences = Sentences()
    #expect(sentences.add("All done.") == [])
    #expect(sentences.add(" Want") == ["All done."])
}

@Test func markdownIsNotReadOut() {
    #expect(split("## Plan\n- **Fix** the `menu`\n1. See [the page](https://x.y/z)\n---\n", by: 4) == ["Plan", "Fix the menu", "See the page"])
}
