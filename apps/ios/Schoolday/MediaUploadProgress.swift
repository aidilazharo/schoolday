import Foundation

/// Actual client request-body progress, not an upload or message acknowledgement.
struct MediaUploadProgress: Equatable {
    let sent: Int64
    let total: Int64
    var fraction: Double { Double(sent) / Double(total) }
    var percent: Int { Int((sent * 100) / total) }
    var label: String { sent == total ? "Waiting for server confirmation…" : "Uploading \(percent)%" }
}

/// Per-task observer. Never persist account information, filenames or byte
/// counts in shared state. Ignore late/reordered callbacks after retirement.
@MainActor final class MediaUploadObserver: NSObject, URLSessionTaskDelegate {
    private let total: Int64
    private var highest: Int64 = 0
    private var lastPercent = 0
    private var handler: ((MediaUploadProgress) -> Void)?

    init(total: Int, onProgress: @escaping (MediaUploadProgress) -> Void) {
        precondition((1...10 * 1024 * 1024).contains(total))
        self.total = Int64(total)
        self.handler = onProgress
        super.init()
    }

    func record(sent: Int64, expected: Int64) {
        guard let handler, expected == total || expected == -1,
              sent > highest, sent <= total else { return }
        highest = sent
        let value = MediaUploadProgress(sent: sent, total: total)
        // At most one update per percentage point. Preserve smaller values
        // for subsequent monotonicity checks without flooding ActivityKit.
        guard value.percent != lastPercent else { return }
        lastPercent = value.percent
        handler(value)
    }

    func finish() { handler = nil }

    nonisolated func urlSession(_ session: URLSession, task: URLSessionTask,
        didSendBodyData bytesSent: Int64, totalBytesSent: Int64, totalBytesExpectedToSend: Int64) {
        Task { @MainActor [weak self] in
            self?.record(sent: totalBytesSent, expected: totalBytesExpectedToSend)
        }
    }

    // Retain the existing authenticated transport's refusal to follow redirects.
    nonisolated func urlSession(_ session: URLSession, task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
        completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}
