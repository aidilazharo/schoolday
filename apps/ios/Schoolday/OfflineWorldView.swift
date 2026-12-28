import Security
import SwiftUI
import WebKit

// The signed-build cutover is enabled only by an explicitly staged local resource.
// Never load the existing debug-only preview resource in a release build.
enum SchooldayWorldBundle {
    static var verificationKey: Data? {
        guard let pin = Bundle.main.object(forInfoDictionaryKey: "WorldRSAPublicKey") as? String else { return nil }
        return Data(base64Encoded: pin)
    }
    static var cutoverDocument: URL? { Bundle.main.url(forResource: "SchooldayWorldCutover", withExtension: "html") }
    static var document: URL? {
        if let cutover = cutoverDocument { return cutover }
        #if DEBUG
        return Bundle.main.url(forResource: "OfflineWorld", withExtension: "html")
        #else
        return nil
        #endif
    }
}

struct WorldAssertion: Decodable {
    let message: String
    let signature: String

    func duration(challenge: String, pin: Data, now: Int64) -> UInt64? {
        let fields = message.components(separatedBy: ".")
        let attributes = [kSecAttrKeyType: kSecAttrKeyTypeRSA, kSecAttrKeyClass: kSecAttrKeyClassPublic] as CFDictionary
        guard fields.count == 4, fields[0] == "world-offline-v1", fields[1] == challenge,
              fields[2].count == 13, fields[3].count == 13,
              let start = Int64(fields[2]), let end = Int64(fields[3]),
              start <= now, now < end, end-start <= 60000,
              let key = SecKeyCreateWithData(pin as CFData, attributes, nil),
              let proof = Data(base64Encoded: signature),
              SecKeyVerifySignature(key, .rsaSignatureMessagePKCS1v15SHA256, Data(message.utf8) as CFData, proof as CFData, nil)
        else { return nil }
        return UInt64(end-now)*1_000_000
    }
}

@MainActor
final class WorldTransport {
    let pin: Data?
    #if DEBUG
    var synthetic: ((String, [String: Any]) throws -> Data)?
    var actions: [String: () -> Void] = [:]
    var deniedCount = 0
    init(testPin: Data, respond: @escaping (String,[String: Any]) throws -> Data) {
        pin = testPin
        synthetic = respond
    }
    #endif
    init() { pin = SchooldayWorldBundle.verificationKey }
    func send<T: Decodable>(_ body: [String: Any], token: String) async throws -> T {
        #if DEBUG
        if let synthetic {
            return try JSONDecoder().decode(T.self, from: synthetic(token,body))
        }
        #endif
        return try await worldRequest(body,token:token)
    }
}

#if DEBUG
@MainActor
struct WorldFixtureMenu<Content: View>: View {
    @ObservedObject var fixture: LiveSchooldayView.NavigationFixture
    @ViewBuilder let legacy: () -> Content
    var body: some View {
        GamesMenu(stagedDocument:fixture.document,token:fixture.actor,transport:fixture.world,legacy:legacy)
            .id(fixture.actor)
    }
}
#endif

@MainActor
struct GamesMenu<Legacy: View>: View {
    let legacy: () -> Legacy
    var token = ""
    var transport = WorldTransport()
    var stagedDocument = SchooldayWorldBundle.document
    @State private var playing = false
    @State private var requested = false
    @State private var launchScene: UIWindowScene?
    @State private var denied = false
    @State private var deadline: UInt64 = 0
    @Environment(\.scenePhase) private var phase

    init(token: String = "", @ViewBuilder legacy: @escaping () -> Legacy) {
        self.token = token
        self.legacy = legacy
    }
    #if DEBUG
    init(stagedDocument: URL?, token: String = "", transport: WorldTransport? = nil, @ViewBuilder legacy: @escaping () -> Legacy) {
        self.stagedDocument = stagedDocument
        self.token = token
        self.transport = transport ?? WorldTransport()
        self.legacy = legacy
    }
    #endif

    var body: some View {
        VStack {
            if playing, let document = stagedDocument {
                Button("Back to Games") { playing = false; deadline = 0 }
                OfflineWorldView(document: document, deadline: deadline).navigationTitle("Schoolday World")
                    .task {
                        let current = DispatchTime.now().uptimeNanoseconds
                        if deadline > current { try? await Task.sleep(nanoseconds: deadline-current) }
                        if !Task.isCancelled { playing = false; deadline = 0 }
                    }
            } else {
                if let pin = transport.pin, !token.isEmpty, stagedDocument != nil {
                    WorldLauncher { scene in launchScene = scene; requested = true }
                        .fixedSize().disabled(requested)
                        .task(id: requested) {
                            guard requested else { return }
                            let nonce = (UUID().uuidString + UUID().uuidString).replacingOccurrences(of: "-", with: "").lowercased()
                            do {
                                let proof: WorldAssertion = try await transport.send(["type":"offline","challenge":nonce], token:token)
                                try Task.checkCancellation()
                                guard launchScene?.activationState == .foregroundActive, let ttl = proof.duration(challenge: nonce, pin: pin, now: Int64(Date().timeIntervalSince1970*1000))
                                else { throw URLError(.userAuthenticationRequired) }
                                deadline = DispatchTime.now().uptimeNanoseconds + ttl
                                denied = false
                                playing = true
                            } catch {
                                if !Task.isCancelled {
                                    denied = true
                                    #if DEBUG
                                    transport.deniedCount += 1
                                    #endif
                                }
                            }
                            requested = false
                        }
                    if denied { Text("Verified student access required.") }
                    WorldSafetyPanel(token: token, transport: transport)
                }
                legacy()
            }
        }.onReceive(NotificationCenter.default.publisher(for: UIScene.willDeactivateNotification)) { note in
            if let scene = note.object as? UIWindowScene, scene === launchScene {
                playing = false; requested = false; deadline = 0; launchScene = nil
            }
        }.onChange(of: phase) { value in
            if value != .active { playing = false; requested = false; deadline = 0 }
        }
    }
}

@MainActor
private struct WorldSafetyPanel: View {
    let token: String
    let transport: WorldTransport
    struct Report: Decodable { let report, reason: String }
    struct Item: Decodable {
        let room, role: String
        let seat: Int
        let granted, paused: Bool?
        let until: Int64?
        let reports: [Report]?
    }
    struct Panel: Decodable { let items: [Item] }
    struct Receipt: Decodable { let ok: Bool }
    @State private var expanded = false
    @State private var items: [Item] = []
    @State private var busy = false
    @State private var notice = ""

    private func action(_ label: String, _ item: Item? = nil, _ type: String = "panel", _ extra: [String:Any] = [:]) -> some View {
        let perform: () -> Void = {
            guard !busy else { return }
            busy = true
            Task { @MainActor in
                defer { busy = false }
                do {
                    if let item {
                        var payload = extra
                        payload["type"] = type
                        payload["room"] = item.room
                        if item.role != "student" { payload["seat"] = item.seat }
                        let _: Receipt = try await transport.send(payload, token: token)
                    }
                    let panel: Panel = try await transport.send(["type":"panel"], token:token)
                    items = panel.items
                    notice = item == nil ? (items.isEmpty ? "No active World seats." : "") : "Recorded."
                } catch { items = []; notice = "World controls unavailable." }
            }
        }
        return Button(label, action: perform).disabled(busy)
            #if DEBUG
            .onAppear { if transport.synthetic != nil { transport.actions[label] = perform } }
            .onDisappear { transport.actions[label] = nil }
            #endif
    }

    var body: some View {
        DisclosureGroup("World safety", isExpanded: $expanded) {
            action("Check my World controls")
            Text(notice)
            ForEach(items.indices, id: \.self) { index in
                let item = items[index]
                Text("Private room "+String(item.room.suffix(8))+" · Seat "+String(item.seat+1))
                if item.role == "guardian", let until = item.until {
                    if item.granted == true { action("Withdraw World consent",item,"revoke",["scope":"world-private-v1"]) }
                    else { action("Allow private World until "+Date(timeIntervalSince1970:Double(until)/1000).formatted(),item,"grant",["scope":"world-private-v1","until":until]) }
                } else if item.role == "teacher" {
                    if item.paused == true { action("Resume access",item,"resume") }
                    else { action("Pause access",item,"pause") }
                    ForEach(item.reports ?? [], id: \.report) { report in
                        Text("Report "+report.report+" · "+report.reason)
                        action("Uphold",item,"review",["report":report.report,"decision":"upheld"])
                        action("Dismiss",item,"review",["report":report.report,"decision":"dismissed"])
                    }
                } else if item.role == "student" {
                    action("Block other player",item,"block")
                    action("Report safety concern",item,"report",["reason":"safety"])
                }
            }
        }
        #if DEBUG
        .onAppear { if transport.synthetic != nil { expanded = true } }
        #endif
    }
}

final class WorldLaunchButton: UIButton {}

private struct WorldLauncher: UIViewRepresentable {
    let play: (UIWindowScene) -> Void

    func makeUIView(context: Context) -> UIButton {
        let button = WorldLaunchButton(type: .system)
        button.setTitle("Play Schoolday World offline", for: .normal)
        button.accessibilityIdentifier = "games.world"
        button.addAction(UIAction { [weak button] _ in
            guard let scene = button?.window?.windowScene, scene.activationState == .foregroundActive else { return }
            play(scene)
        }, for: .touchUpInside)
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
    var deadline: UInt64 = 0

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
        config.websiteDataStore = .nonPersistent()
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        let view = WorldBrowser(frame: .zero, configuration: config)
        view.navigationDelegate = delegate
        if deadline > DispatchTime.now().uptimeNanoseconds { view.pendingDocument = document }
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}

    static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) {
        (view as? WorldBrowser)?.pendingDocument = nil
        view.stopLoading()
        view.navigationDelegate = nil
    }
}
