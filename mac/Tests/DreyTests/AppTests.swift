import AppKit
import Foundation
import Testing
import WebKit
@testable import DreyKit

/// Each test runs the real server and page on its own new, empty data. The page has to be built first: `pnpm build`.
@MainActor
struct AppTests {
    @Test func serverStartsAndStops() async throws {
        let server = try makeServer(port: 4491)
        try await server.start()
        #expect(server.isRunning)
        // A second one must say so instead of quietly using the first one's data.
        await #expect(throws: Server.Failure.self) { try await makeServer(port: 4491).start() }
        await server.stop()
        #expect(!server.isRunning)
    }

    @Test func leavingSavesTheLastWords() async throws {
        try await withPage(port: 4492) { page, server in
            page.press(".bottom-bar .primary")
            try await wait(for: "document.activeElement?.isContentEditable", on: page)
            _ = try await page.run("document.execCommand('insertText', false, 'Written just before quitting')")
            #expect(await page.save())
            let found = try await get("cards?q=quitting", from: server)
            #expect(found.contains("Written just before quitting"))
            #expect(try await get("boards/sample-board", from: server).contains("Written just before quitting"))
        }
    }

    @Test func unsavedChangesAreReported() async throws {
        try await withPage(port: 4493) { page, server in
            await server.stop()
            page.press(".bottom-bar .primary")
            try await wait(for: "document.querySelector('.save-state').dataset.state !== 'saved'", on: page)
            #expect(await !page.save())
        }
    }

    @Test func newCardInAllCardsIsNotOnABoard() async throws {
        try await withPage(port: 4494) { page, server in
            page.press(".sidebar .row-main")
            try await wait(for: "document.querySelector('.gallery .primary')", on: page)
            page.press(".bottom-bar .primary, .gallery .primary")
            try await wait(for: "document.querySelector('dialog[open]')", on: page)
            page.press(".bottom-bar .primary, .gallery .primary")
            #expect(await page.save())
            #expect(try await count("cards", from: server) == 6)
            #expect(try await get("boards/sample-board", from: server).components(separatedBy: "\"cardId\"").count - 1 == 5)
        }
    }

    @Test func pinchingZooms() async throws {
        try await withPage(port: 4495) { page, _ in
            let zoom = "new DOMMatrix(getComputedStyle(document.querySelector('.react-flow__viewport')).transform).a"
            let before = try #require(try await page.run("return \(zoom)") as? Double)
            for (phase, amount) in [(1, 0.0), (2, 0.25), (4, 0.0)] {
                page.webView.magnify(with: try pinch(phase: phase, amount: amount, at: NSPoint(x: 700, y: 400)))
            }
            try await wait(for: "\(zoom) > \(before) * 1.1", on: page)
            let after = try #require(try await page.run("return \(zoom)") as? Double)
            #expect(abs(after / before - 1.25) < 0.02)
        }
    }

    @Test func exportAsksWhereToSave() async throws {
        try await withPage(port: 4496) { page, server in
            page.press(".sidebar footer button")
            let export = "[...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent === 'Export everything')"
            try await wait(for: export, on: page)
            _ = try await page.run("\(export).click()")
            let window = try #require(page.webView.window)
            for _ in 0..<100 where window.attachedSheet == nil { try await Task.sleep(for: .milliseconds(50)) }
            let panel = try #require(window.attachedSheet as? NSSavePanel)
            #expect(panel.nameFieldStringValue.hasPrefix("drey-export-"))
            // Pressing Save can't be tested here: closing the panel would end the test run along with it.
        }
    }
}

/* ---------- Helpers ---------- */

@MainActor
private func makeServer(port: Int) throws -> Server {
    // `pnpm ship` tests the code inside the app it built. Otherwise this is the project itself.
    let code = ProcessInfo.processInfo.environment["DREY_CODE"].map { URL(filePath: $0) }
        ?? URL(filePath: #filePath).appending(path: "../../../..").standardizedFileURL
    let folders = ProcessInfo.processInfo.environment["PATH", default: ""].split(separator: ":")
    let node = try #require(folders.map { URL(filePath: "\($0)/node") }.first { FileManager.default.isExecutableFile(atPath: $0.path) })
    let data = FileManager.default.temporaryDirectory.appending(path: "drey-test-\(UUID())")
    try FileManager.default.createDirectory(at: data, withIntermediateDirectories: true)
    return Server(.init(node: node, code: code, data: data, port: port, log: data.appending(path: "test.log")))
}

@MainActor
func withPage(port: Int, _ work: (Page, Server) async throws -> Void) async throws {
    let server = try makeServer(port: port)
    try await server.start()
    let page = Page(home: server.url, storage: .nonPersistent())
    let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1200, height: 800), styleMask: .borderless, backing: .buffered, defer: false)
    window.isReleasedWhenClosed = false
    window.contentView = page.webView
    window.orderBack(nil)
    page.load()
    do {
        try await wait(for: "document.querySelectorAll('.react-flow__node').length >= 5", on: page)
        try await work(page, server)
    } catch {
        window.close()
        await server.stop()
        throw error
    }
    window.close()
    await server.stop()
    try FileManager.default.removeItem(at: server.config.data)
}

extension Page {
    func run(_ script: String) async throws -> Any? {
        try await webView.callAsyncJavaScript(script, contentWorld: .page)
    }
}

@MainActor
func wait(for condition: String, on page: Page) async throws {
    for _ in 0..<200 {
        if (try? await page.run("return !!(\(condition))")) as? Bool == true { return }
        try await Task.sleep(for: .milliseconds(50))
    }
    Issue.record("Waited 10 seconds for \(condition)")
}

@MainActor
private func get(_ path: String, from server: Server) async throws -> String {
    let url = try #require(URL(string: "\(server.url)/api/\(path)"))
    return String(decoding: try await URLSession.shared.data(from: url).0, as: UTF8.self)
}

@MainActor
private func count(_ path: String, from server: Server) async throws -> Int {
    let list = try JSONSerialization.jsonObject(with: Data(try await get(path, from: server).utf8))
    return (list as? [Any])?.count ?? -1
}

/// Makes the event a trackpad sends. There is no public way to do this, so the numbers come from macOS itself:
/// 29 is a gesture, field 110 its kind (8 is a pinch), 113 how far, and 132 whether it begins, changes or ends.
private func pinch(phase: Int, amount: Double, at point: NSPoint) throws -> NSEvent {
    let event = try #require(CGEvent(source: nil))
    event.type = CGEventType(rawValue: 29)!
    event.setIntegerValueField(CGEventField(rawValue: 110)!, value: 8)
    event.setDoubleValueField(CGEventField(rawValue: 113)!, value: amount)
    event.setIntegerValueField(CGEventField(rawValue: 132)!, value: Int64(phase))
    event.location = CGPoint(x: point.x, y: (NSScreen.screens.first?.frame.height ?? 0) - point.y)
    return try #require(NSEvent(cgEvent: event))
}
