import XCTest
@testable import Schoolday

final class RoomHistoryFenceTests: XCTestCase {
    func testMutationAndNewerReadRetireOlderResultAndError() {
        var scope = RoomHistoryFence()
        let beforeSend = scope.begin()
        scope.invalidate()
        XCTAssertFalse(scope.accepts(beforeSend))
        let afterSend = scope.begin()
        XCTAssertTrue(scope.accepts(afterSend))
        let reconnect = scope.begin()
        XCTAssertFalse(scope.accepts(afterSend))
        XCTAssertTrue(scope.accepts(reconnect))
        scope.invalidate()
        XCTAssertFalse(scope.accepts(reconnect))
        XCTAssertFalse(RoomHistoryFence().accepts(reconnect))
    }
}
