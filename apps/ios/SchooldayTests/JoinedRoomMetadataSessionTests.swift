import XCTest
import CryptoKit
@testable import Schoolday

final class JoinedRoomMetadataSessionTests: XCTestCase {
    private final class Memory: JoinedMetadataStorage {
        var bytes: Data?
        var value: SymmetricKey?
        var failRetire = false
        func read() throws -> Data? { bytes }
        func write(_ bytes: Data) throws { self.bytes = bytes }
        func delete() throws { bytes = nil }
        func key(create: Bool) throws -> SymmetricKey? {
            if value == nil, create { value = SymmetricKey(size: .bits256) }
            return value
        }
        func retireKey() throws {
            if failRetire { throw NSError(domain: "fixture", code: 1) }
            value = nil
        }
    }
    private let owner = JoinedMetadataOwner(base: "https://example.invalid", account: "fixture", sessionExpiry: 500_000, instance: "process-a")
    private let rev = String(repeating: "a", count: 64)
    private func clock(_ delta: Int64) -> JoinedMetadataClock { .init(wall: 100_000 + delta, mono: 10_000 + delta) }
    private func wire(_ issued: Int64 = 100_000, account: String? = nil, roomName: String = "Private fixture room") -> [String: Any] {
        let room: [String: Any] = ["id": "room-a", "name": roomName, "kind": "class", "institutionId": "school-a",
            "institutionName": "Fixture school", "institutionKind": "school", "logoKey": NSNull()]
        return ["schema": 1, "account": account ?? owner.account, "scope": String(repeating: "b", count: 64), "issuedAt": issued,
            "serverTime": issued + 1, "expiresAt": issued + 75_000, "order": [rev], "tombstones": [String](),
            "upserts": [["revision": rev, "room": room]]]
    }
    @MainActor private func seed(_ session: JoinedRoomMetadataSession) throws {
        XCTAssertTrue(session.accept(try XCTUnwrap(session.begin(owner, clock(0))), wire(), owner, clock(1000)))
    }
    @MainActor func testDeviceKeychainAndAtomicFileRetirement() throws {
        let storage = DeviceJoinedMetadataStorage(fixtureNamespace: UUID())
        defer {
            XCTAssertNoThrow(try storage.retireKey())
            XCTAssertNoThrow(try storage.delete())
        }
        let session = JoinedRoomMetadataSession(storage: storage)
        try seed(session)
        XCTAssertNotNil(try storage.key(create: false))
        XCTAssertFalse(String(decoding: try XCTUnwrap(storage.read()), as: UTF8.self).contains("Private fixture room"))
        XCTAssertEqual(session.visible(owner, clock(2000)).map(\.id), ["room-a"])
        let pending = try XCTUnwrap(session.begin(owner, clock(3000)))
        let reopened = JoinedRoomMetadataSession(storage: storage)
        XCTAssertNil(try storage.read()); XCTAssertNil(try storage.key(create: false))
        XCTAssertTrue(reopened.visible(owner, clock(4000)).isEmpty)
        XCTAssertFalse(session.accept(pending, wire(103_000), owner, clock(4000)))
        XCTAssertNil(try storage.read()); XCTAssertNil(try storage.key(create: false))
        let fresh = try XCTUnwrap(reopened.begin(owner, clock(5000)))
        XCTAssertTrue(reopened.accept(fresh, wire(105_000), owner, clock(6000)))
        var tampered = try XCTUnwrap(storage.read())
        tampered[tampered.count - 1] ^= 1
        try storage.write(tampered)
        XCTAssertTrue(reopened.visible(owner, clock(7000)).isEmpty)
        XCTAssertNil(try storage.read()); XCTAssertNil(try storage.key(create: false))
    }
    @MainActor func testDeviceKeychainExpiryAccountSwitchAndRevocationRetireRows() throws {
        let storage = DeviceJoinedMetadataStorage(fixtureNamespace: UUID())
        defer {
            XCTAssertNoThrow(try storage.retireKey())
            XCTAssertNoThrow(try storage.delete())
        }
        let session = JoinedRoomMetadataSession(storage: storage)
        try seed(session)
        XCTAssertEqual(session.visible(owner, clock(2000)).map(\.id), ["room-a"])
        // The locally encrypted slot and key must retire when the original grant expires.
        XCTAssertTrue(session.visible(owner, clock(75_000)).isEmpty)
        XCTAssertNil(try storage.read())
        XCTAssertNil(try storage.key(create: false))

        let fresh = try XCTUnwrap(session.begin(owner, clock(76_000)))
        XCTAssertTrue(session.accept(fresh, wire(176_000), owner, clock(77_000)))
        let late = try XCTUnwrap(session.begin(owner, clock(78_000)))
        let switched = JoinedMetadataOwner(base: owner.base, account: "fixture-other",
            sessionExpiry: owner.sessionExpiry, instance: "process-b")
        XCTAssertTrue(session.visible(switched, clock(79_000)).isEmpty)
        XCTAssertFalse(session.accept(late, wire(178_000), switched, clock(79_000)))
        XCTAssertNil(try storage.read())
        XCTAssertNil(try storage.key(create: false))

        let newAccount = try XCTUnwrap(session.begin(switched, clock(80_000)))
        XCTAssertTrue(session.accept(newAccount,
            wire(180_000, account: switched.account, roomName: "Second fictional room"), switched, clock(81_000)))
        XCTAssertEqual(session.visible(switched, clock(82_000)).map(\.name), ["Second fictional room"])
        let revocation = try XCTUnwrap(session.begin(switched, clock(83_000)))
        XCTAssertTrue(session.retire())
        XCTAssertFalse(session.accept(revocation, wire(183_000, account: switched.account), switched, clock(84_000)))
        XCTAssertTrue(session.visible(switched, clock(84_000)).isEmpty)
        XCTAssertNil(try storage.read())
        XCTAssertNil(try storage.key(create: false))
    }
#if DEBUG && targetEnvironment(simulator)
    @MainActor func testSimulatorNavigationFixtureControllerRetiresStorage() throws {
        let fixture = JoinedMetadataUiController()
        defer { XCTAssertNoThrow(try fixture.retire()) }
        // Match the real UI test sequence, using the real simulator keychain
        // and fixture-private file. Do not substitute a mocked session.
        XCTAssertEqual(try fixture.seed().map(\.name), ["Synthetic fixture alpha"])
        XCTAssertTrue(try fixture.expire().isEmpty)
        XCTAssertEqual(try fixture.seed().map(\.name), ["Synthetic fixture alpha"])
        XCTAssertTrue(try fixture.switchAccount().isEmpty)
        XCTAssertEqual(try fixture.seed().map(\.name), ["Synthetic fixture beta"])
        XCTAssertTrue(try fixture.retire().isEmpty)
        XCTAssertEqual(try fixture.seed().map(\.name), ["Synthetic fixture beta"])
        XCTAssertTrue(try fixture.retire().isEmpty)
    }
#endif
    @MainActor func testEncryptedSlotAndColdRestartRetireKey() throws {
        let memory = Memory(), session = JoinedRoomMetadataSession(storage: memory)
        try seed(session)
        XCTAssertFalse(String(decoding: try XCTUnwrap(memory.bytes), as: UTF8.self).contains("Private fixture room"))
        XCTAssertEqual(session.visible(owner, clock(2000)).map(\.id), ["room-a"])
        let restarted = JoinedRoomMetadataSession(storage: memory)
        XCTAssertNil(memory.bytes); XCTAssertNil(memory.value)
        XCTAssertTrue(restarted.visible(owner, clock(2000)).isEmpty)
    }
    @MainActor func testSupersededRequestTamperingLogoutAndExpiry() throws {
        let memory = Memory(), session = JoinedRoomMetadataSession(storage: memory)
        try seed(session)
        let old = try XCTUnwrap(session.begin(owner, clock(10_000)))
        let new = try XCTUnwrap(session.begin(owner, clock(11_000)))
        XCTAssertEqual(new.known, [rev])
        XCTAssertFalse(session.accept(old, wire(111_000), owner, clock(12_000)))
        XCTAssertTrue(session.transportFailure(new, owner, clock(12_000)))
        var tampered = try XCTUnwrap(memory.bytes)
        tampered[tampered.count - 1] ^= 1; memory.bytes = tampered
        XCTAssertTrue(session.visible(owner, clock(13_000)).isEmpty)
        XCTAssertNil(memory.value); XCTAssertNil(memory.bytes)
        let late = try XCTUnwrap(session.begin(owner, clock(15_000)))
        XCTAssertTrue(session.retire())
        XCTAssertFalse(session.accept(late, wire(115_000), owner, clock(16_000)))
        let fresh = try XCTUnwrap(session.begin(owner, clock(20_000)))
        XCTAssertTrue(session.accept(fresh, wire(120_000), owner, clock(21_000)))
        XCTAssertTrue(session.visible(owner, clock(95_000)).isEmpty)
        let replay = try XCTUnwrap(session.begin(owner, clock(96_000)))
        XCTAssertFalse(session.accept(replay, wire(120_000), owner, clock(97_000)))
        XCTAssertNil(memory.value); XCTAssertNil(memory.bytes)
    }
    @MainActor func testFailedRetirementAndAccountSwitchFailClosed() throws {
        let memory = Memory(), session = JoinedRoomMetadataSession(storage: memory)
        try seed(session)
        memory.failRetire = true
        XCTAssertFalse(session.retire())
        XCTAssertNil(session.begin(owner, clock(10_000)))
        XCTAssertTrue(session.visible(owner, clock(10_000)).isEmpty)
        memory.failRetire = false
        let request = try XCTUnwrap(session.begin(owner, clock(10_000)))
        XCTAssertTrue(session.accept(request, wire(110_000), owner, clock(11_000)))
        let changed = JoinedMetadataOwner(base: owner.base, account: "another", sessionExpiry: owner.sessionExpiry, instance: owner.instance)
        XCTAssertTrue(session.visible(changed, clock(12_000)).isEmpty)
        XCTAssertNil(memory.bytes); XCTAssertNil(memory.value)
    }
}
