import SwiftUI

struct GamesMenu<Legacy: View>: View {
    let legacy: () -> Legacy

    init(@ViewBuilder legacy: @escaping () -> Legacy) {
        self.legacy = legacy
    }
    #if DEBUG
    var stagedDocument = Bundle.main.url(forResource: "OfflineWorld", withExtension: "html")
    @State private var playing = false

    init(stagedDocument: URL?, @ViewBuilder legacy: @escaping () -> Legacy) {
        self.stagedDocument = stagedDocument
        self.legacy = legacy
    }
    #endif

    var body: some View {
        VStack {
            #if DEBUG
            if let document = stagedDocument {
                WorldLauncher { playing = true }
                    .fixedSize()
                    .navigationDestination(isPresented: $playing) {
                        OfflineWorldView(document: document).navigationTitle("Schoolday World")
                    }
            }
            #endif
            legacy()
        }
    }
}

#if DEBUG
import WebKit

final class WorldLaunchButton: UIButton {}

private struct WorldLauncher: UIViewRepresentable {
    let play: () -> Void

    func makeUIView(context: Context) -> UIButton {
        let button = WorldLaunchButton(type: .system)
        button.setTitle("Play Schoolday World offline", for: .normal)
        button.accessibilityIdentifier = "games.world"
        button.addAction(UIAction { _ in play() }, for: .touchUpInside)
        return button
    }

    func updateUIView(_ view: UIButton, context: Context) {}
}

// Starting Babylon on a detached zero-sized surface can race the first layout.
final class WorldBrowser: WKWebView {
    var pendingDocument: URL?

    override func didMoveToWindow() {
        super.didMoveToWindow()
        startIfVisible()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        startIfVisible()
    }

    private func startIfVisible() {
        guard window != nil, !bounds.isEmpty, let document = pendingDocument else { return }
        pendingDocument = nil
        loadFileURL(document, allowingReadAccessTo: document)
    }
}

struct OfflineWorldView: UIViewRepresentable {
    let document: URL

    final class Coordinator: NSObject, WKNavigationDelegate {
        let document: URL
        init(document: URL) { self.document = document }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            let local = action.targetFrame?.isMainFrame == true && action.request.url == document
            decisionHandler(local ? .allow : .cancel)
        }
    }

    func makeCoordinator() -> Coordinator { Coordinator(document: document) }

    func makeUIView(context: Context) -> WKWebView {
        makeBrowser(delegate: context.coordinator)
    }

    func makeBrowser(delegate: Coordinator) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        let view = WorldBrowser(frame: .zero, configuration: config)
        view.navigationDelegate = delegate
        view.pendingDocument = document
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}

    static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) {
        (view as? WorldBrowser)?.pendingDocument = nil
        view.stopLoading()
        view.navigationDelegate = nil
    }
}
#endif
