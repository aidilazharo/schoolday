#if DEBUG
import SwiftUI
import WebKit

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
        let view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = delegate
        view.loadFileURL(document, allowingReadAccessTo: document)
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}

    static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) {
        view.stopLoading()
        view.navigationDelegate = nil
    }
}
#endif
