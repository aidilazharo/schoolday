import SwiftUI
import UIKit
import VisionKit
import AVFoundation
import Accessibility

struct PairingScannerButton: View {
    let onCode: (String) -> Void
    @State private var scanning = false
    @State private var notice = ""
    @State private var requesting = false
    private enum VoiceOverTarget: Hashable { case openScanner, scannerHeading }
    @AccessibilityFocusState(for: .voiceOver) private var voiceOverTarget: VoiceOverTarget?

    var body: some View {
        Button("Scan private pairing QR") {
            requesting = true
            Task { @MainActor in
                defer { requesting = false }
                guard DataScannerViewController.isSupported else {
                    notice = "Live QR scanning is not supported on this device. Paste the private pairing code instead."
                    return
                }
                let granted = await AVCaptureDevice.requestAccess(for: .video)
                guard granted else { notice = "Camera access denied. Enable it in iOS Settings or paste the code."; return }
                guard DataScannerViewController.isAvailable else { notice = "Camera unavailable. Paste the code instead."; return }
                notice = ""; scanning = true
            }
        }.disabled(requesting)
        .accessibilityIdentifier("private-pairing-scan")
        .accessibilityHint("Opens the camera. You can paste a pairing code instead.")
        .accessibilityFocused($voiceOverTarget, equals: .openScanner)
        .sheet(isPresented: $scanning, onDismiss: { voiceOverTarget = .openScanner }) {
            VStack(alignment: .leading, spacing: 12) {
                Text("Scan a private pairing code")
                    .font(.title2.bold())
                    .accessibilityAddTraits(.isHeader)
                    .accessibilityFocused($voiceOverTarget, equals: .scannerHeading)
                Text("Scan only a QR code shared privately by your contact.").font(.subheadline)
                Button("Cancel and return to pairing") { scanning = false }
                    .accessibilityIdentifier("private-pairing-scan-cancel")
                    .accessibilityHint("Closes the camera so you can paste the code instead.")
                PairingScanner { code in
                    scanning = false
                    if let code { onCode(code); notice = "Code scanned. Review it before joining." }
                    else { notice = "Scanner unavailable. Paste the code instead." }
                }
            }.padding()
            .onAppear { voiceOverTarget = .scannerHeading }
        }
        .onChange(of: notice) { _, message in
            // Only fixed status copy is announced. Never announce the QR value or key.
            guard !message.isEmpty else { return }
            AccessibilityNotification.Announcement(message).post()
        }
        if !notice.isEmpty { Text(notice).font(.caption) }
    }
}

private struct PairingScanner: UIViewControllerRepresentable {
    let result: (String?) -> Void
    func makeCoordinator() -> Coordinator { Coordinator(result) }
    func makeUIViewController(context: Context) -> DataScannerViewController {
        let controller = DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.qr])], recognizesMultipleItems: false)
        controller.delegate = context.coordinator
        DispatchQueue.main.async {
            guard !context.coordinator.finished else { return }
            do { try controller.startScanning() }
            catch { context.coordinator.finish(controller, nil) }
        }
        return controller
    }
    func updateUIViewController(_ uiViewController: DataScannerViewController, context: Context) {}
    static func dismantleUIViewController(_ uiViewController: DataScannerViewController, coordinator: Coordinator) {
        coordinator.finished = true
        uiViewController.stopScanning()
    }
    final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        let result: (String?) -> Void
        var finished = false
        init(_ result: @escaping (String?) -> Void) { self.result = result }
        func finish(_ scanner: DataScannerViewController, _ code: String?) {
            guard !finished else { return }
            finished = true; scanner.stopScanning(); result(code)
        }
        func dataScanner(_ dataScanner: DataScannerViewController, didAdd addedItems: [RecognizedItem], allItems: [RecognizedItem]) {
            for item in addedItems {
                guard case .barcode(let barcode) = item, let code = barcode.payloadStringValue else { continue }
                let parts = code.trimmingCharacters(in: .whitespacesAndNewlines).split(separator: ".", omittingEmptySubsequences: false)
                guard parts.count == 2, let id = UUID(uuidString: String(parts[0])),
                      parts[1].count == 64, parts[1].utf8.allSatisfy({ (48...57).contains($0) || (65...70).contains($0) || (97...102).contains($0) }) else { continue }
                finish(dataScanner, id.uuidString.lowercased() + "." + parts[1].lowercased())
                break
            }
        }
    }
}
