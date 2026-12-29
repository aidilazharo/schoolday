import XCTest
@testable import Schoolday

final class JoinedRoomMetadataPolicyTests: XCTestCase {
    private let owner = JoinedMetadataOwner(base: "https://example.invalid", account: "fixture", sessionExpiry: 500_000, instance: "process-a")
    private let a = String(repeating: "a", count: 64)
    private let b = String(repeating: "b", count: 64)
    private let scope = String(repeating: "c", count: 64)
    private func clock(_ delta: Int64) -> JoinedMetadataClock { .init(wall: 100_000 + delta, mono: 10_000 + delta) }
    private func room(_ id: String = "room-a") -> [String: Any] {
        ["id": id, "name": "Fixture room", "kind": "class", "institutionId": "school-a",
         "institutionName": "Fixture school", "institutionKind": "school", "logoKey": NSNull()]
    }
    private func entry(_ revision: String, _ id: String = "room-a") -> [String: Any] {
        ["revision": revision, "room": room(id)]
    }
    private func wire(_ issued: Int64 = 100_000, order: [String]? = nil, updates: [[String: Any]]? = nil,
                      retired: [String] = [], newScope: String? = nil) -> [String: Any] {
        ["schema": 1, "account": owner.account, "scope": newScope ?? scope, "issuedAt": issued,
         "serverTime": issued + 10, "expiresAt": issued + 75_000, "order": order ?? [a],
         "upserts": updates ?? [entry(a)], "tombstones": retired]
    }
    private func first() throws -> JoinedMetadataGrant {
        try XCTUnwrap(JoinedRoomMetadataPolicy.apply(owner, nil, wire(), clock(0), clock(1000)))
    }
    private func body(_ data: Data, failure: Error? = nil) -> AsyncThrowingStream<UInt8, Error> {
        AsyncThrowingStream { continuation in
            for byte in data { continuation.yield(byte) }
            if let failure { continuation.finish(throwing: failure) }
            else { continuation.finish() }
        }
    }
    func testAuthenticatedMetadataBodyRejectsInterruptedResponses() async throws {
        let valid = Data("{\"schema\":1}".utf8)
        let decoded = try await JoinedMetadataBody.decode(body(valid))
        XCTAssertEqual(decoded["schema"] as? Int, 1)
        for partial in [Data(), Data(valid.dropLast()), valid] {
            do {
                _ = try await JoinedMetadataBody.decode(body(partial, failure: URLError(.networkConnectionLost)))
                XCTFail("An interrupted HTTP body must not preserve an offline grant")
            } catch {
                XCTAssertTrue(error is JoinedMetadataBody.Invalid)
                XCTAssertFalse(error is URLError)
            }
        }
    }
    func testAuthenticatedMetadataBodyRejectsInvalidAndOversizedResponses() async {
        for invalid in [Data([255]), Data("[]".utf8), Data(repeating: 32, count: 512 * 1024 + 1)] {
            do {
                _ = try await JoinedMetadataBody.decode(body(invalid))
                XCTFail("Invalid metadata body accepted")
            } catch {
                XCTAssertFalse(error is URLError)
                XCTAssertFalse(error is CancellationError)
            }
        }
    }
    func testAuthenticatedMetadataBodyPreservesCancellation() async {
        do {
            _ = try await JoinedMetadataBody.decode(body(Data(), failure: CancellationError()))
            XCTFail("Cancellation silently accepted")
        } catch {
            XCTAssertTrue(error is CancellationError)
        }
    }
    func testBoundOwnerExpiryAndClockDiscontinuity() throws {
        let first = try first()
        XCTAssertEqual(JoinedRoomMetadataPolicy.visible(owner, first, clock(2000)).map(\.id), ["room-a"])
        let changed = JoinedMetadataOwner(base: owner.base, account: owner.account, sessionExpiry: owner.sessionExpiry, instance: "process-b")
        XCTAssertTrue(JoinedRoomMetadataPolicy.visible(changed, first, clock(2000)).isEmpty)
        XCTAssertTrue(JoinedRoomMetadataPolicy.visible(owner, first, clock(75_000)).isEmpty)
        XCTAssertTrue(JoinedRoomMetadataPolicy.visible(owner, first, .init(wall: 102_000, mono: 20_000)).isEmpty)
        XCTAssertTrue(JoinedRoomMetadataPolicy.visible(owner, first, clock(500)).isEmpty)
        let short = JoinedMetadataOwner(base: owner.base, account: owner.account, sessionExpiry: 103_000, instance: owner.instance)
        let bounded = try XCTUnwrap(JoinedRoomMetadataPolicy.apply(short, nil, wire(), clock(0), clock(1000)))
        XCTAssertTrue(JoinedRoomMetadataPolicy.visible(short, bounded, clock(3000)).isEmpty)
    }
    func testExactDeltasScopeChangesAndRevocation() throws {
        let first = try first()
        let next = wire(110_000, order: [b], updates: [entry(b, "room-b")], retired: [a])
        let fresh = try XCTUnwrap(JoinedRoomMetadataPolicy.apply(owner, first, next, clock(10_000), clock(11_000)))
        XCTAssertEqual(JoinedRoomMetadataPolicy.visible(owner, fresh, clock(12_000)).map(\.id), ["room-b"])
        XCTAssertNil(JoinedRoomMetadataPolicy.apply(owner, first, wire(110_000, order: [b], updates: [entry(b, "room-b")]), clock(10_000), clock(11_000)))
        XCTAssertNil(JoinedRoomMetadataPolicy.apply(owner, first, wire(110_000, order: [a], updates: [], newScope: String(repeating:"d", count:64)), clock(10_000), clock(11_000)))
        let empty = wire(110_000, order: [], updates: [], retired: [a])
        XCTAssertTrue(try XCTUnwrap(JoinedRoomMetadataPolicy.apply(owner, first, empty, clock(10_000), clock(11_000))).entries.isEmpty)
    }
    func testReplayDuplicateUnknownFieldsAndCoercionFailClosed() throws {
        let first = try first()
        XCTAssertNil(JoinedRoomMetadataPolicy.apply(owner, first, wire(), clock(10_000), clock(11_000)))
        XCTAssertNil(JoinedRoomMetadataPolicy.apply(owner, first, wire(110_000, order: [a,b], updates: [entry(b)]), clock(10_000), clock(11_000)))
        var privateRoom = room(); privateRoom["preview"] = "private fixture"
        var extra = wire(); extra["upserts"] = [["revision": a, "room": privateRoom]]
        XCTAssertNil(JoinedRoomMetadataPolicy.apply(owner, nil, extra, clock(0), clock(1000)))
        let schemas:[Any] = [true, "1", 1.5]
        for schema in schemas {
            var invalid = wire(); invalid["schema"] = schema
            XCTAssertNil(JoinedRoomMetadataPolicy.apply(owner, nil, invalid, clock(0), clock(1000)))
        }
        var other = wire(); other["account"] = "another"
        XCTAssertNil(JoinedRoomMetadataPolicy.apply(owner, nil, other, clock(0), clock(1000)))
        XCTAssertNil(JoinedRoomMetadataPolicy.apply(owner, nil, wire(), clock(0), clock(75_000)))
    }
    func testExpiredGrantCannotRetainKnownRevision() throws {
        let first = try first()
        XCTAssertEqual(JoinedRoomMetadataPolicy.known(owner, first, clock(10_000)), [a])
        XCTAssertTrue(JoinedRoomMetadataPolicy.known(owner, first, clock(75_000)).isEmpty)
        XCTAssertNil(JoinedRoomMetadataPolicy.apply(owner, first, wire(180_000, order: [a], updates: []), clock(80_000), clock(81_000)))
        XCTAssertNotNil(JoinedRoomMetadataPolicy.apply(owner, first, wire(180_000), clock(80_000), clock(81_000)))
    }
}
