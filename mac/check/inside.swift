import AppKit
import WebKit

// Uses the finished app from the inside, the way a person would from the outside. mac/check.ts loads this into a copy of it that nobody sees.
// Nothing here is part of the app, and macOS needs no permission for it, unlike for programs that control another one.

struct Problem: Error, CustomStringConvertible {
    let description: String
}

@_cdecl("dreyCheck")
public func dreyCheck() {
    let environment = ProcessInfo.processInfo.environment
    guard let part = environment["DREY_CHECK"], let answer = environment["DREY_CHECK_ANSWER"] else { return }
    Task { @MainActor in
        var said = "ok"
        do {
            let app = try await OpenApp()
            switch part {
            case "first": try await app.firstTime(picture: environment["DREY_CHECK_PICTURE"])
            case "again": try await app.again()
            default: throw Problem(description: "There is no part “\(part)”.")
            }
        } catch {
            said = "\(error)"
        }
        try? said.write(toFile: answer, atomically: true, encoding: .utf8)
    }
}

@MainActor
struct OpenApp {
    let window: NSWindow
    let web: WKWebView

    /// Waits for the window, and shows it without anyone seeing it: a page in a hidden window stands still.
    init() async throws {
        let found = try await waitFor("a window with the page in it") {
            for window in NSApp?.windows ?? [] {
                if let web = window.contentView.flatMap(Self.page) { return (window, web) }
            }
            return nil
        }
        (window, web) = found
        // Otherwise the page also stands still while other windows cover this one.
        web.perform(Selector(("_setWindowOcclusionDetectionEnabled:")), with: nil)
        // Behind the picture on the desktop.
        window.level = NSWindow.Level(Int(CGWindowLevelForKey(.desktopWindow)) - 1)
        NSApp.unhideWithoutActivation()
        window.orderBack(nil)
        try await see("document.querySelectorAll('.react-flow__node-card').length >= 5", "the cards on the board")
        try await see("document.visibilityState === 'visible'", "the page being visible")
    }

    private static func page(in view: NSView) -> WKWebView? {
        if let web = view as? WKWebView { return web }
        for part in view.subviews { if let web = page(in: part) { return web } }
        return nil
    }

    func firstTime(picture: String?) async throws {
        let name = Bundle.main.object(forInfoDictionaryKey: "CFBundleName") as? String ?? "nothing"
        _ = try await waitFor("the board’s name in the title of the window") { window.title == "How learning sticks – \(name)" ? true : nil }
        try expect(NSApp.windows.filter { $0.isVisible && $0.canBecomeMain }.count == 1, "There is more than one window.")
        try expect(window.firstResponder === web, "Keys don’t go to the page until you click on it.")
        let room = window.contentLayoutRect.size
        try expect(web.frame.size == room, "The page is \(web.frame.size) in a window with room for \(room).")
        let page = try await run("return [innerWidth, innerHeight, document.documentElement.scrollWidth, document.documentElement.scrollHeight]") as? [Int]
        try expect(page == [Int(room.width), Int(room.height), Int(room.width), Int(room.height)], "The page doesn’t fill the window exactly: \(page ?? [])")
        try await see(everythingInView, "all of the first board in view")
        let seen = try await waitFor("the page to appear in the window") { takePicture().flatMap { Self.showsSomething($0) ? $0 : nil } }
        if let picture { try NSBitmapImageRep(cgImage: seen).representation(using: .png, properties: [:])?.write(to: URL(filePath: picture)) }

        press(",")
        try await see("document.querySelector('dialog.settings[open]')", "Settings after ⌘,")
        _ = try await run("[...document.querySelectorAll('dialog.settings button')].find((b) => b.textContent === 'Done').click()")
        try await see("!document.querySelector('dialog[open]')", "Settings closing again")

        press("n")
        try await see("document.activeElement?.closest('.react-flow__node-card')", "a new card to write in after ⌘N")
        write("Written in the finished app")
        try await see(card("Written in the finished app"), "the words on the card")
        // What is written within half a second is undone together.
        try await Task.sleep(for: .milliseconds(600))
        write(" by mistake")
        try await see(card("Written in the finished app by mistake"), "more words on the card")
        press("z")
        try await see(card("Written in the finished app"), "the card without them after ⌘Z")
        press("z", shift: true)
        try await see(card("Written in the finished app by mistake"), "them coming back after ⇧⌘Z")
        press("z")
        try await see(card("Written in the finished app"), "the card without them after ⌘Z")

        _ = try await run("window.before = true")
        press("r")
        try await see("!window.before && \(card("Written in the finished app"))", "the same card after ⌘R")

        press("n")
        try await see("document.activeElement?.closest('.react-flow__node-card')", "another new card after ⌘N")
        write("Written just before quitting")
        press("q")
    }

    func again() async throws {
        try await see("\(card("Written in the finished app")) && \(card("Written just before quitting"))", "both cards after opening the app again")
        try await see("document.querySelectorAll('.react-flow__node-card').length === 7", "seven cards")
    }

    // MARK: - What a person does

    /// Presses a key together with ⌘. The page hears of it first, and the menus only if it has no use for it.
    private func press(_ key: String, shift: Bool = false) {
        // Later, because quitting waits for work that couldn't go on while this is running.
        RunLoop.main.perform { [window] in
            MainActor.assumeIsolated {
                let event = NSEvent.keyEvent(
                    with: .keyDown, location: .zero, modifierFlags: shift ? [.command, .shift] : .command,
                    timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil,
                    characters: key, charactersIgnoringModifiers: shift ? key.uppercased() : key, isARepeat: false,
                    keyCode: [",": 43, "n": 45, "q": 12, "r": 15, "z": 6][key]!)!
                if !window.performKeyEquivalent(with: event) { _ = NSApp.mainMenu?.performKeyEquivalent(with: event) }
            }
        }
    }

    /// Writes the way input methods do. Pressing keys would use the one that is switched on right now, and that may be a Chinese one.
    private func write(_ text: String) {
        (web as? NSTextInputClient)?.insertText(text, replacementRange: NSRange(location: NSNotFound, length: 0))
    }

    // MARK: - What a person sees

    private func card(_ title: String) -> String {
        "[...document.querySelectorAll('.react-flow__node-card .card-title')].some((t) => t.textContent === '\(title)')"
    }

    /// The board glides into place when it opens for the first time. The view is only saved once it has arrived.
    private let everythingInView = """
        localStorage.getItem('drey:view:sample-board') && [...document.querySelectorAll('.react-flow__node')].every((node) => {
          const [n, b] = [node, document.querySelector('.react-flow')].map((e) => e.getBoundingClientRect());
          return n.left >= b.left && n.top >= b.top && n.right <= b.right && n.bottom <= b.bottom;
        })
        """

    private func run(_ script: String) async throws -> Any? {
        try await web.callAsyncJavaScript(script, contentWorld: .page)
    }

    private func see(_ condition: String, _ what: String) async throws {
        _ = try await waitFor(what) { (try? await run("return !!(\(condition))")) as? Bool == true ? true : nil }
    }

    private func expect(_ condition: Bool, _ otherwise: String) throws {
        if !condition { throw Problem(description: otherwise) }
    }

    /// The window as it is on the screen, with its title. An app may always do this with its own windows.
    private func takePicture() -> CGImage? {
        typealias TakePicture = @convention(c) (CGRect, UInt32, UInt32, UInt32) -> Unmanaged<CGImage>?
        // Newer versions of Swift don't offer this function anymore, but macOS still has it.
        guard let symbol = dlsym(dlopen(nil, RTLD_NOW), "CGWindowListCreateImage") else { return nil }
        return unsafeBitCast(symbol, to: TakePicture.self)(.null, 1 << 3, UInt32(window.windowNumber), 1 << 0)?.takeRetainedValue()
    }

    /// Whether there is something dark next to something light in the middle of the window, as text is. A page can work and still not be drawn.
    private static func showsSomething(_ picture: CGImage) -> Bool {
        let (width, height) = (picture.width / 2, picture.height / 2)
        guard let middle = picture.cropping(to: CGRect(x: width / 2, y: height / 2, width: width, height: height)) else { return false }
        var greys = [UInt8](repeating: 0, count: width * height)
        let drawn = greys.withUnsafeMutableBytes { bytes in
            guard let context = CGContext(
                data: bytes.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width,
                space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return false }
            context.draw(middle, in: CGRect(x: 0, y: 0, width: width, height: height))
            return true
        }
        return drawn && Int(greys.max() ?? 0) - Int(greys.min() ?? 0) > 100
    }
}

@MainActor
private func waitFor<T>(_ what: String, _ look: () async -> T?) async throws -> T {
    let end = ContinuousClock.now + .seconds(15)
    while ContinuousClock.now < end {
        if let found = await look() { return found }
        try await Task.sleep(for: .milliseconds(30))
    }
    throw Problem(description: "Waited 15 seconds for \(what).")
}
