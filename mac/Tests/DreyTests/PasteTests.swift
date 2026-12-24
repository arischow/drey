import AppKit
import Testing
import WebKit
@testable import DreyKit

/// WebKit cleans up what other apps put on the clipboard before the page gets to see it. The page's own tests can't show what is left of it.
@MainActor
struct PasteTests {
    @Test func listsAndTablesFromOtherAppsSurvive() async throws {
        let clipboard = Clipboard.own
        defer { clipboard.releaseGlobally() }
        try #require(NSPasteboard.general.name == clipboard.name && NSPasteboard(name: .general).name == clipboard.name)

        try await withPage(port: 4487) { page, _ in
            _ = try await page.run("window.pasted = []; addEventListener('paste', (e) => pasted.push(e.clipboardData.getData('text/html')), true)")
            for (index, (html, expected)) in Self.samples.enumerated() {
                page.press(".bottom-bar .primary")
                try await wait(for: "document.activeElement?.isContentEditable && !document.activeElement.textContent", on: page)
                // The first line would become the title.
                try await press("Enter", on: page)
                clipboard.clearContents()
                clipboard.setString(html, forType: .html)
                clipboard.setString("Only the plain text", forType: .string)
                try #require(page.webView.window).makeFirstResponder(page.webView)
                NSApplication.shared.sendAction(#selector(NSText.paste(_:)), to: page.webView, from: nil)
                try await wait(for: "pasted.length === \(index + 1)", on: page)
                let shown = try await page.run("""
                    return [...document.querySelectorAll('.ProseMirror p')].map((line) => {
                      const lists = [];
                      for (let e = line.parentElement; !e.matches('.ProseMirror'); e = e.parentElement) if (e.matches('ul, ol')) lists.unshift(e.dataset.type ?? e.tagName);
                      return [...lists, line.closest('li')?.dataset.checked, line.textContent].filter(Boolean).join(' ');
                    }).join('\\n')
                    """) as? String
                let seen = try await page.run("return pasted.at(-1)") as? String ?? ""
                #expect(shown == expected, "WebKit made this of it:\n\(seen)")
                try await press("Escape", on: page)
                try await wait(for: "!document.querySelector('.ProseMirror')", on: page)
            }
        }
    }

    private func press(_ key: String, on page: Page) async throws {
        _ = try await page.run("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: '\(key)', bubbles: true, cancelable: true }))")
    }

    private static let samples = [
        (table, "Method | Recall\nSpacing | 80%"),
        (word, "UL Naps\nUL UL Short ones\nOL First\nOL Second"),
        (github, "taskList true Read\ntaskList taskList false Take notes"),
    ]
    private static func line(_ level: Int, _ sign: String, _ words: String) -> String {
        """
        <p class=MsoListParagraphCxSpMiddle style='margin-left:\(36 * level).0pt;mso-add-space:auto;text-indent:-18.0pt;mso-list:l0 level\(level) lfo1'><![if !supportLists]><span lang=EN-GB style='font-family:Symbol;mso-fareast-font-family:Symbol'><span style='mso-list:Ignore'>\(sign)<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp;&nbsp; </span></span></span><![endif]><span lang=EN-GB>\(words)<o:p></o:p></span></p>


        """
    }
    private static let word = """
        <html xmlns:o="urn:schemas-microsoft-com:office:office"
        xmlns:w="urn:schemas-microsoft-com:office:word"
        xmlns="http://www.w3.org/TR/REC-html40">
        <head><meta name=Generator content="Microsoft Word 15"><style>
        <!--
         /* Style Definitions */
        p.MsoNormal, li.MsoNormal
        	{margin:0cm;
        	font-size:12.0pt;}
        p.MsoListParagraphCxSpMiddle
        	{mso-style-priority:34;
        	margin-left:36.0pt;}
         /* List Definitions */
        @list l0
        	{mso-list-id:1;}
        @list l0:level1
        	{mso-level-number-format:bullet;}
        -->
        </style></head><body lang=EN-GB><!--StartFragment-->\(line(1, "·", "Naps"))\(line(2, "o", "Short ones"))\(line(1, "1.", "First"))\(line(1, "2.", "Second"))<!--EndFragment--></body></html>
        """
    private static let github = """
        <ul class="contains-task-list"><li class="task-list-item"><input type="checkbox" class="task-list-item-checkbox" checked=""> Read
        <ul class="contains-task-list"><li class="task-list-item"><input type="checkbox" class="task-list-item-checkbox"> Take notes</li></ul></li></ul>
        """
    private static let table = "<table><thead><tr><th>Method</th><th>Recall</th></tr></thead><tbody><tr><td>Spacing</td><td>80%</td></tr></tbody></table>"
}

/// Stands in for the real clipboard, which belongs to whoever is using this Mac. WebKit asks for that one by its name.
@MainActor
private enum Clipboard {
    static let own: NSPasteboard = {
        let own = NSPasteboard(name: .init("local.drey.test.\(UUID())"))
        typealias Find = @convention(c) (AnyClass, Selector, NSString) -> NSPasteboard
        let selector = Selector(("pasteboardWithName:"))
        let find = class_getClassMethod(NSPasteboard.self, selector)!
        let original = unsafeBitCast(method_getImplementation(find), to: Find.self)
        let (general, name) = (NSPasteboard.Name.general.rawValue, own.name.rawValue)
        let instead: @convention(block) (AnyClass, NSString) -> NSPasteboard = { type, wanted in
            original(type, selector, wanted as String == general ? name as NSString : wanted)
        }
        method_setImplementation(find, imp_implementationWithBlock(instead))
        let ownInstead: @convention(block) (AnyClass) -> NSPasteboard = { type in original(type, selector, name as NSString) }
        method_setImplementation(class_getClassMethod(NSPasteboard.self, Selector(("generalPasteboard")))!, imp_implementationWithBlock(ownInstead))
        return own
    }()
}
