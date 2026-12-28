#if DEBUG && targetEnvironment(simulator)
import SwiftUI

// Disposable simulator-only controller. Uses the real metadata session,
// separately named Keychain/file storage and a synthetic monotonic clock.
// There is no account lookup, network transport, or live cache access.
@MainActor final class JoinedMetadataUiController {
    private enum Failure: Error { case begin, unexpectedKnown, accept, visible, erasure, lateAcceptance, retire }
    private let storage = DeviceJoinedMetadataStorage(fixtureNamespace: UUID())
    private lazy var cache = JoinedRoomMetadataSession(storage: storage)
    private var owner = JoinedMetadataOwner(base: "https://example.invalid", account: "fixture-alpha",
                                            sessionExpiry: 1_000_000, instance: "fixture-process-alpha")
    private var delta: Int64 = 0
    private var name: String { owner.account == "fixture-alpha" ? "Synthetic fixture alpha" : "Synthetic fixture beta" }
    private var clock: JoinedMetadataClock { .init(wall: 100_000 + delta, mono: 10_000 + delta) }

    private func wire(_ identity: JoinedMetadataOwner, _ issued: Int64, _ label: String) -> [String: Any] {
        let revision = String(repeating: "a", count: 64)
        let room: [String: Any] = [
            "id": "room-a", "name": label, "kind": "class", "institutionId": "school-a",
            "institutionName": "Synthetic fixture school", "institutionKind": "school", "logoKey": NSNull()
        ]
        return ["schema": 1, "account": identity.account, "scope": String(repeating: "b", count: 64),
                "issuedAt": issued, "serverTime": issued, "expiresAt": issued + 75_000,
                "order": [revision], "tombstones": [String](), "upserts": [["revision": revision, "room": room]]]
    }

    private func verifiedErasure(_ rows: [JoinedRoomMetadata]) throws -> [JoinedRoomMetadata] {
        guard rows.isEmpty, try storage.read() == nil, try storage.key(create: false) == nil else {
            throw Failure.erasure
        }
        return rows
    }

    func seed() throws -> [JoinedRoomMetadata] {
        delta += 1_000
        let started = clock
        guard let request = cache.begin(owner, started) else { throw Failure.begin }
        guard request.known.isEmpty else { throw Failure.unexpectedKnown }
        delta += 100
        guard cache.accept(request, wire(owner, started.wall, name), owner, clock) else { throw Failure.accept }
        let rows = cache.visible(owner, clock)
        guard rows.count == 1, rows.first?.name == name else { throw Failure.visible }
        return rows
    }

    func expire() throws -> [JoinedRoomMetadata] {
        delta += 75_000
        return try verifiedErasure(cache.visible(owner, clock))
    }

    func switchAccount() throws -> [JoinedRoomMetadata] {
        let old = owner, oldName = name
        guard let pending = cache.begin(old, clock) else { throw Failure.begin }
        owner = .init(base: old.base, account: "fixture-beta", sessionExpiry: old.sessionExpiry, instance: "fixture-process-beta")
        delta += 1_000
        let rows = cache.visible(owner, clock)
        guard !cache.accept(pending, wire(old, clock.wall, oldName), owner, clock) else { throw Failure.lateAcceptance }
        return try verifiedErasure(rows)
    }

    func retire() throws -> [JoinedRoomMetadata] {
        guard cache.retire() else { throw Failure.retire }
        return try verifiedErasure(cache.visible(owner, clock))
    }
}

@MainActor struct JoinedMetadataUiFixture: View {
    @Environment(\.scenePhase) private var phase
    @State private var controller: JoinedMetadataUiController?
    @State private var rows: [JoinedRoomMetadata] = []
    @State private var failure: String?
    @State private var fixtureInstance = UUID()
    @State private var backgroundRetirements = 0

    @discardableResult
    private func apply(_ action: (JoinedMetadataUiController) throws -> [JoinedRoomMetadata]) -> Bool {
        if controller == nil { controller = JoinedMetadataUiController() }
        guard let controller else { return false }
        do { rows = try action(controller); return true }
        catch { rows = []; failure = String(describing: error); _ = try? controller.retire(); return false }
    }

    var body: some View {
        VStack(spacing: 8) {
            // Separate fixture controls are not part of the real metadata view.
            HStack {
                Button("Seed") { _ = apply { try $0.seed() } }.accessibilityIdentifier("fixture-seed")
                Button("Expire") { _ = apply { try $0.expire() } }.accessibilityIdentifier("fixture-expire")
                Button("Switch") { _ = apply { try $0.switchAccount() } }.accessibilityIdentifier("fixture-switch")
            }.buttonStyle(.bordered).controlSize(.large)
            HStack {
                Button("Revoke") { _ = apply { try $0.retire() } }.accessibilityIdentifier("fixture-revoke")
                Button("Sign out") { _ = apply { try $0.retire() } }.accessibilityIdentifier("fixture-signout")
            }.buttonStyle(.bordered).controlSize(.large)
            if let failure {
                Text("Fixture failure: " + failure).accessibilityIdentifier("fixture-failure")
            }
            Text(rows.isEmpty ? "Fixture empty" : "Fixture row ready")
                .accessibilityIdentifier("fixture-state")
            // Actual scene lifecycle evidence; never incremented by fixture
            // buttons or by an app relaunch. Only a successful storage purge
            // on the OS-delivered background transition advances this count.
            Text("Background retirements: \(backgroundRetirements)")
                .font(.caption)
                .accessibilityLabel(Text("\(fixtureInstance.uuidString)|\(backgroundRetirements)"))
                .accessibilityIdentifier("fixture-lifecycle")
            OfflineJoinedRoomsView(rows: rows)
        }
        // The simulator can lay out a bare WindowGroup with its content
        // origin at y=0. Reserve a fixture-only top inset so action buttons
        // cannot be covered by the system status bar or window chrome.
        .padding(.top, 60)
        .onChange(of: phase) { _, next in
            if next != .active, controller != nil {
                let erased = apply { try $0.retire() }
                if next == .background, erased { backgroundRetirements += 1 }
            }
        }
        .onDisappear {
            if let controller { _ = try? controller.retire() }
            rows = []
        }
    }
}
#endif
