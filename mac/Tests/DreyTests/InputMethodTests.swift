import AppKit
import Testing
import WebKit
@testable import DreyKit

/// Chinese, Japanese and Korean are written with an input method: it shows what it makes of the letters so far, and Enter or Escape
/// ends that. Those keys aren't meant for drey, but it still hears of them, and WebKit only tells it when the input method is done.
@MainActor
struct InputMethodTests {
    /// Everywhere that Enter or Escape would otherwise do something: how to get there, and what is only there until then.
    nonisolated private static let places: [(name: String, open: [String], stays: String)] = [
        ("the name of a board", [doubleClick(".sidebar .row-main", "How learning sticks")], ".sidebar input.rename"),
        ("the name of a group", [doubleClick(".section-label")], ".section-label input"),
        ("the label of a connection", [doubleClick(".link-label button")], ".link-label input"),
        ("the search on a board", [click(".bottom-bar button", "Add existing")], ".picker input"),
        ("a card on a board", [click(".bottom-bar button", "New card")], ".react-flow__node-card .ProseMirror"),
        ("the address of a link", [doubleClick(".card-title", "Spacing"), click("[aria-label='Link to a website']")], ".format-bar input"),
        ("a card in All cards", [click(".sidebar .row-main", "All cards"), click(".tile")], "dialog[open] .ProseMirror"),
    ]

    @Test(arguments: places.indices) func keysOfAnInputMethodDoNothingElse(place: Int) async throws {
        let (name, open, stays) = Self.places[place]
        try await withPage(port: 4480 + place) { page, _ in
            for step in open { try await wait(for: step, on: page) }
            let field = "document.querySelector(\"\(stays)\")"
            try await wait(for: "\(field) && document.activeElement === \(field)", on: page)
            let input = InputMethod(for: page.webView)
            let written = "(\(field).value ?? \(field).textContent)"
            _ = try await page.run("window.heard = []; addEventListener('keydown', (e) => heard.push(`${e.key} ${e.keyCode} ${e.isComposing}`), true)")

            try await input.press("n", 45) { $0.compose("n") }
            try await wait(for: "\(written).endsWith('n')", on: page)
            try await input.press("i", 34) { $0.compose("你") }
            try await wait(for: "\(written).endsWith('你')", on: page)
            try await input.press("\r", 36) { $0.finish("你") }
            try await wait(for: "heard.length === 3", on: page)
            try await Task.sleep(for: .milliseconds(150))
            let heard = try await page.run("return heard.join(', ')") as? String ?? ""
            #expect(try await page.run("return !!\(field) && \(written).endsWith('你')") as? Bool == true, "Enter ended \(name). Keys: \(heard)")
            guard try await page.run("return !!\(field)") as? Bool == true else { return }

            try await input.press("h", 4) { $0.compose("好") }
            try await wait(for: "\(written).endsWith('你好')", on: page)
            try await input.press("\u{1b}", 53) { $0.finish("") }
            try await wait(for: "heard.length === 5", on: page)
            try await Task.sleep(for: .milliseconds(150))
            let all = try await page.run("return heard.join(', ')") as? String ?? ""
            #expect(try await page.run("return !!\(field) && \(written).endsWith('你')") as? Bool == true, "Escape ended \(name). Keys: \(all)")
        }
    }

    nonisolated private static func find(_ selector: String, _ text: String) -> String {
        "[...document.querySelectorAll(\"\(selector)\")].find((e) => e.textContent.includes('\(text)'))"
    }
    nonisolated private static func click(_ selector: String, _ text: String = "") -> String {
        "((e) => e && (e.click(), true))(\(find(selector, text)))"
    }
    nonisolated private static func doubleClick(_ selector: String, _ text: String = "") -> String {
        "\(find(selector, text))?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))"
    }
}

/// Stands in for the input method that is switched on, which can be any. WebKit asks it first about every key, as it always does,
/// and works out by itself what to tell the page and in which order.
@MainActor
final class InputMethod {
    private static var answers: [ObjectIdentifier: (InputMethod) -> Void] = [:]
    private static let takeOver: Void = {
        let method = class_getInstanceMethod(NSTextInputContext.self, Selector(("handleEventByInputMethod:completionHandler:")))!
        let block: @convention(block) (NSTextInputContext, NSEvent, @escaping @convention(block) (Bool) -> Void) -> Void = { context, _, done in
            // AppKit only does this on the main thread.
            nonisolated(unsafe) let (context, done) = (context, done)
            MainActor.assumeIsolated {
                guard let web = context.client as? WKWebView, let answer = answers.removeValue(forKey: ObjectIdentifier(web)) else { return done(false) }
                answer(InputMethod(for: web))
                done(true)
            }
        }
        method_setImplementation(method, imp_implementationWithBlock(block))
    }()

    private let web: WKWebView
    init(for web: WKWebView) {
        self.web = web
        _ = Self.takeOver
    }

    /// Presses a key that the input method has a use for.
    func press(_ character: String, _ code: UInt16, _ answer: @escaping (InputMethod) -> Void) async throws {
        let window = try #require(web.window)
        window.makeFirstResponder(web)
        // The page tells the app a moment later that the cursor is in some text now.
        for _ in 0..<200 where web.inputContext == nil { try await Task.sleep(for: .milliseconds(10)) }
        Self.answers[ObjectIdentifier(web)] = answer
        for type in [NSEvent.EventType.keyDown, .keyUp] {
            window.sendEvent(try #require(NSEvent.keyEvent(
                with: type, location: .zero, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
                context: nil, characters: character, charactersIgnoringModifiers: character, isARepeat: false, keyCode: code)))
        }
        try #require(Self.answers[ObjectIdentifier(web)] == nil, "WebKit didn’t ask the input method about \(character.debugDescription).")
    }

    private static let here = NSRange(location: NSNotFound, length: 0)
    private var client: NSTextInputClient { web as! NSTextInputClient }
    /// Shows underlined text that isn't final yet.
    func compose(_ text: String) {
        client.setMarkedText(text, selectedRange: NSRange(location: (text as NSString).length, length: 0), replacementRange: Self.here)
    }
    /// Replaces it with the final text, or with nothing.
    func finish(_ text: String) {
        client.insertText(text, replacementRange: Self.here)
    }
}
