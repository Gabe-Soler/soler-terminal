import CmuxSyntaxHighlighting
import Testing

@Suite("Cmux token palette")
struct TokenPaletteTests {
    @Test("Dark keywords use published product blue")
    func darkKeywordIsProductBlue() {
        #expect(TokenPalette.cmuxDark.keyword.hexString == "#0091FF")
    }

    @Test("Light keywords use product-blue-on-foreground")
    func lightKeywordIsReadableProductBlue() {
        #expect(TokenPalette.cmuxLight.keyword.hexString == "#006DC1")
        #expect(TokenPalette.cmuxLight.type.hexString == "#0073D9")
        #expect(TokenPalette.cmuxLight.regexp.hexString == "#0088FF")
    }

    @Test("Surfaces keep brand neutrals")
    func neutralsMatchMarketingTokens() {
        #expect(TokenPalette.cmuxDark.foreground.hexString == "#EDEDED")
        #expect(TokenPalette.cmuxLight.foreground.hexString == "#171717")
        #expect(TokenPalette.cmuxLight.comment.hexString == "#737373")
    }

    @Test("File Preview uses the prettier.io themes: Prism GitHub (light) and Dracula (dark)")
    func themesUsePrettierPalettes() {
        #expect(TokenTheme.light.palette == TokenPalette.prettierLight)
        #expect(TokenTheme.dark.palette == TokenPalette.prettierDark)

        #expect(TokenPalette.prettierLight.foreground.hexString == "#393A34")
        #expect(TokenPalette.prettierLight.comment.hexString == "#999988")
        #expect(TokenPalette.prettierLight.keyword.hexString == "#00009F")
        #expect(TokenPalette.prettierLight.string.hexString == "#E3116C")
        #expect(TokenPalette.prettierLight.number.hexString == "#36ACAA")
        #expect(TokenPalette.prettierLight.attribute.hexString == "#00A4DB")

        #expect(TokenPalette.prettierDark.foreground.hexString == "#F8F8F2")
        #expect(TokenPalette.prettierDark.comment.hexString == "#6272A4")
        #expect(TokenPalette.prettierDark.keyword.hexString == "#BD93F9")
        #expect(TokenPalette.prettierDark.string.hexString == "#FF79C6")
        #expect(TokenPalette.prettierDark.type.hexString == "#50FA7B")
        #expect(TokenPalette.prettierDark.attribute.hexString == "#F1FA8C")
    }

    @Test("Parses hash and bare hex")
    func tokenColorParsesHex() throws {
        let hashed = try #require(TokenColor(hex: "#0091ff"))
        let bare = try #require(TokenColor(hex: "0091FF"))
        #expect(hashed == bare)
        #expect(hashed.hexKey == "0091FF")
        #expect(TokenColor(hex: "nope") == nil)
    }
}
