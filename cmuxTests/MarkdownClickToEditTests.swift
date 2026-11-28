import Foundation
import Testing

#if canImport(cmux_DEV)
@testable import cmux_DEV
#elseif canImport(cmux)
@testable import cmux
#endif

@Suite("Markdown click to edit")
struct MarkdownClickToEditTests {
    private func caret(_ source: String, _ snippet: String, occurrence: Int = 0, delta: Int, fraction: Double = 0) -> Int {
        MarkdownClickToEdit.caretLocation(
            in: source,
            for: .init(snippet: snippet, occurrence: occurrence, caretDelta: delta, fraction: fraction)
        )
    }

    private func offset(of needle: String, in source: String) -> Int {
        (source as NSString).range(of: needle).location
    }

    @Test("A click in plain text puts the cursor at the same character in the source")
    func plainText() {
        let source = "# Title\n\nHello brave new world.\n"
        // Clicked between "brave " and "new".
        #expect(caret(source, "brave new", delta: 6) == offset(of: "new world", in: source))
    }

    @Test("Markup around the clicked text is skipped over")
    func insideFormatting() {
        let source = "Some **bold words** here.\n"
        #expect(caret(source, "bold words", delta: 5) == offset(of: "words**", in: source))
    }

    @Test("The same text later in the file is found by its occurrence")
    func repeatedText() {
        let source = "- item\n- item\n- item\n"
        let third = (source as NSString).range(of: "item", options: .backwards).location
        #expect(caret(source, "item", occurrence: 2, delta: 0) == third)
    }

    @Test("Whitespace that differs between rendered text and source still matches")
    func flexibleWhitespace() {
        let source = "A paragraph that\n   wraps onto two lines.\n"
        #expect(caret(source, "that wraps", delta: 5) == offset(of: "wraps onto", in: source))
    }

    @Test("Text that is not in the source falls back to the click's height on the page")
    func fallsBackToFraction() {
        let source = "one\ntwo\nthree\nfour\n"
        #expect(caret(source, "missing", delta: 0, fraction: 0.5) == offset(of: "three", in: source))
        #expect(caret(source, "", delta: 0, fraction: 0) == 0)
        #expect(caret(source, "", delta: 0, fraction: 1) == offset(of: "four", in: source))
    }

    @Test("The preview's message body becomes a request")
    func parsesMessage() {
        let body: [String: Any] = ["action": "editAtPoint", "snippet": "abc", "occurrence": 2, "caretDelta": 1, "fraction": 0.25]
        #expect(MarkdownClickToEdit.Request(messageBody: body)
            == .init(snippet: "abc", occurrence: 2, caretDelta: 1, fraction: 0.25))
        #expect(MarkdownClickToEdit.Request(messageBody: ["action": "openMarkdownFile"]) == nil)
    }
}
