import AppKit
import Observation
import SwiftUI
import WebKit

/// The web page with drey's whole interface, and the few things a browser would normally do around it.
@MainActor
@Observable
final class Page: NSObject {
    private(set) var title = Bundle.appName
    @ObservationIgnored let webView: WKWebView
    @ObservationIgnored private let home: URL
    @ObservationIgnored private var titleObserver: NSKeyValueObservation?

    init(home: URL, storage: WKWebsiteDataStore = .default()) {
        self.home = home
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = storage
        configuration.userContentController.addUserScript(
            WKUserScript(source: Self.pinchToZoom, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        webView = WKWebView(frame: .zero, configuration: configuration)
        super.init()
        webView.navigationDelegate = self
        // Adds “Inspect Element” to the right-click menu.
        webView.isInspectable = true
        titleObserver = webView.observe(\.title) { [weak self] webView, _ in
            MainActor.assumeIsolated {
                guard let title = webView.title, !title.isEmpty else { return }
                // The page writes “drey” in its title, but the app's title is its name.
                self?.title = title.replacing(/drey$/, with: Bundle.appName)
            }
        }
    }

    func load() {
        webView.load(URLRequest(url: home))
    }

    /// Asks the page to save now, and waits for it. Returns false if something could not be saved.
    func save() async -> Bool {
        let state = try? await webView.callAsyncJavaScript("""
            // The page saves everything when it is about to be left.
            window.dispatchEvent(new Event('pagehide'));
            const indicator = document.querySelector('.save-state');
            for (let i = 0; i < 100; i++) {
              await new Promise((resolve) => setTimeout(resolve, 50));
              if (indicator?.dataset.state !== 'saving') break;
            }
            return indicator?.dataset.state ?? 'saved';
            """, contentWorld: .page)
        // A page that doesn't answer at all has crashed, and has nothing left to save.
        return state == nil || state as? String == "saved"
    }

    /// Presses a button on the page, unless a dialog is covering it.
    func press(_ selector: String) {
        webView.callAsyncJavaScript(
            "if (!document.querySelector('dialog[open]')) document.querySelector(selector)?.click()",
            arguments: ["selector": selector], in: nil, in: .page)
    }

    /// Chrome reports a pinch on the trackpad as scrolling with Ctrl held down, and xyflow zooms on that.
    /// WebKit has its own events for it instead, so this translates them. Scrolling by 50 doubles the zoom in xyflow.
    private static let pinchToZoom = """
        let scale = 1;
        addEventListener('gesturestart', (e) => { e.preventDefault(); scale = 1; }, { passive: false });
        addEventListener('gesturechange', (e) => {
          e.preventDefault();
          const deltaY = -50 * Math.log2(e.scale / scale);
          scale = e.scale;
          e.target.dispatchEvent(new WheelEvent('wheel', {
            deltaY, ctrlKey: true, clientX: e.clientX, clientY: e.clientY, bubbles: true, cancelable: true, view: window,
          }));
        }, { passive: false });
        """
}

extension Page: WKNavigationDelegate {
    /// Only drey itself opens in this window. Downloads get saved, and links in cards open in your browser.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = action.request.url else { return .cancel }
        if action.shouldPerformDownload { return .download }
        if url.host() == home.host(), url.port == home.port { return .allow }
        if ["http", "https", "mailto"].contains(url.scheme) { NSWorkspace.shared.open(url) }
        return .cancel
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    /// Without this, shortcuts would do nothing until you click somewhere on the page.
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        webView.window?.makeFirstResponder(webView)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        load()
    }
}

extension Page: WKDownloadDelegate {
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String) async -> URL? {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = suggestedFilename
        let answer = if let window = webView.window { await panel.beginSheetModal(for: window) } else { await panel.begin() }
        guard answer == .OK, let url = panel.url else { return nil }
        // The panel has already asked about replacing a file, but a download never does that by itself.
        try? FileManager.default.trashItem(at: url, resultingItemURL: nil)
        return url
    }

    func download(_ download: WKDownload, didFailWithError error: any Error, resumeData: Data?) {
        // Pressing Cancel in the panel also ends up here.
        if (error as? URLError)?.code != .cancelled { NSAlert(error: error).runModal() }
    }
}

/// Lets SwiftUI show the page.
struct PageView: NSViewRepresentable {
    let page: Page

    func makeNSView(context: Context) -> WKWebView { page.webView }
    func updateNSView(_ webView: WKWebView, context: Context) {}
}
