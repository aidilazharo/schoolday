import XCTest
@testable import Schoolday

final class BiometricAccessStateTests: XCTestCase {
    func testRequiresSuccessfulCurrentSingleUsePrompt() throws {
        var state = BiometricAccessState()
        XCTAssertTrue(state.locked("account-a", enabled: true))
        XCTAssertFalse(state.locked("account-a", enabled: false))
        let denied = try XCTUnwrap(state.begin("account-a"))
        XCTAssertNil(state.begin("account-a"))
        XCTAssertFalse(state.finish(denied, current: "account-a", verified: false))
        XCTAssertFalse(state.finish(denied, current: "account-a", verified: true))
        let approved = try XCTUnwrap(state.begin("account-a"))
        XCTAssertTrue(state.finish(approved, current: "account-a", verified: true))
        XCTAssertFalse(state.locked("account-a", enabled: true))
        XCTAssertTrue(state.locked("account-b", enabled: true))
    }

    func testRejectsBackgroundAndStaleSessionCallbacks() throws {
        var state = BiometricAccessState()
        let beforeBackground = try XCTUnwrap(state.begin("account-a"))
        state.enterBackground()
        XCTAssertNil(state.begin("account-a"))
        state.enterForeground()
        XCTAssertFalse(state.finish(beforeBackground, current: "account-a", verified: true))
        let beforeSwitch = try XCTUnwrap(state.begin("account-a"))
        XCTAssertFalse(state.finish(beforeSwitch, current: "account-b", verified: true))
        let beforeLogout = try XCTUnwrap(state.begin("account-a"))
        state.invalidate()
        XCTAssertFalse(state.finish(beforeLogout, current: nil, verified: true))
        XCTAssertTrue(state.locked("account-a", enabled: true))
    }
}
