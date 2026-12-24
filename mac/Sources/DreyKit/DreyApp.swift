import SwiftUI

/// The app itself: one window, and the menus.
public struct DreyApp: App {
    @NSApplicationDelegateAdaptor private var delegate: AppDelegate

    public init() {}

    public var body: some Scene {
        Window(Bundle.appName, id: "main") {
            MainView(model: delegate.model)
                .frame(minWidth: 640, minHeight: 420)
        }
        .defaultSize(width: 1280, height: 820)
        .commands {
            CommandGroup(replacing: .appSettings) {
                Button("Settings…") { delegate.model.page.press(".sidebar footer button") }
                    .keyboardShortcut(",")
            }
            CommandGroup(replacing: .newItem) {
                Button("New Card") { delegate.model.page.press(".bottom-bar .primary, .gallery .primary") }
                    .keyboardShortcut("n")
            }
            CommandGroup(before: .toolbar) {
                Button("Reload") { Task { await delegate.model.reload() } }
                    .keyboardShortcut("r")
                Divider()
            }
            CommandGroup(replacing: .help) {
                Button("Show Server Log") { NSWorkspace.shared.open(delegate.model.server.config.log) }
            }
        }
    }
}

struct MainView: View {
    let model: Model

    var body: some View {
        switch model.state {
        case .starting:
            ProgressView()
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .task { await model.start() }
        case .running:
            PageView(page: model.page)
                .navigationTitle(model.page.title)
        case .failed(let reason):
            ContentUnavailableView {
                Label("drey couldn’t start", systemImage: "exclamationmark.triangle")
            } description: {
                Text(reason).textSelection(.enabled)
            } actions: {
                Button("Try Again") { model.state = .starting }
            }
        }
    }
}

/// Ties the server and the page together.
@MainActor
@Observable
final class Model {
    enum State {
        case starting, running
        case failed(String)
    }

    var state = State.starting
    let server: Server
    let page: Page

    init(_ config: Server.Config) {
        server = Server(config)
        page = Page(home: server.url)
    }

    func start() async {
        do {
            try await server.start()
            page.load()
            state = .running
        } catch {
            state = .failed(error.localizedDescription)
        }
    }

    func reload() async {
        if await canLeavePage(orElse: "Reload Anyway") { page.load() }
    }

    /// Returns false if the user would rather stay, because something isn't saved.
    func quit() async -> Bool {
        guard await canLeavePage(orElse: "Quit Anyway") else { return false }
        await server.stop()
        return true
    }

    private func canLeavePage(orElse leave: String) async -> Bool {
        guard case .running = state, await !page.save() else { return true }
        page.webView.window?.makeKeyAndOrderFront(nil)
        let alert = NSAlert()
        alert.messageText = "Your last changes haven’t been saved"
        alert.informativeText = "drey keeps trying. If you leave now, you lose them."
        alert.addButton(withTitle: "Keep Open")
        alert.addButton(withTitle: leave).hasDestructiveAction = true
        return alert.runModal() == .alertSecondButtonReturn
    }
}

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    let model = Model(.fromBundle)

    func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { true }

    /// macOS asks before quitting. The answer comes a moment later, once everything is saved.
    func applicationShouldTerminate(_ app: NSApplication) -> NSApplication.TerminateReply {
        Task { app.reply(toApplicationShouldTerminate: await model.quit()) }
        return .terminateLater
    }
}

extension Bundle {
    /// “Drey”, or something like “Drey folding-toggles” if `pnpm try` made it for a branch.
    static var appName: String { main.object(forInfoDictionaryKey: "CFBundleName") as? String ?? "Drey" }
}

extension Server.Config {
    static var fromBundle: Self {
        let environment = ProcessInfo.processInfo.environment
        func path(_ key: String) -> URL { URL(filePath: Bundle.main.object(forInfoDictionaryKey: key) as? String ?? "/missing-\(key)") }
        let code = Bundle.main.bundleURL.appending(path: "Contents/Resources/app")
        var config = Self(node: path("DreyNode"), code: code, data: path("DreyData"))
        // Only the apps that `pnpm try` makes have these, so that they can be open together with the installed one.
        if let port = Bundle.main.object(forInfoDictionaryKey: "DreyPort") as? Int { config.port = port }
        if let log = Bundle.main.object(forInfoDictionaryKey: "DreyLog") as? String { config.log = URL(filePath: log) }
        // For trying the app on other data: open --env DREY_DATA=/some/folder Drey.app
        if let data = environment["DREY_DATA"] { config.data = URL(filePath: data) }
        if let port = environment["PORT"].flatMap(Int.init) { config.port = port }
        return config
    }
}
