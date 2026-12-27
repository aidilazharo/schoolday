import XCTest
@testable import Schoolday

final class NotificationPermissionAccessTests: XCTestCase {
    func testOnlyAuthorizedAndProvisionalAccessPermitRegistration() {
        XCTAssertEqual(NotificationPermissionAccess(.authorized), .allowed)
        XCTAssertEqual(NotificationPermissionAccess(.provisional), .quiet)
        XCTAssertTrue(NotificationPermissionAccess(.authorized).canRegister)
        XCTAssertTrue(NotificationPermissionAccess(.provisional).canRegister)
        XCTAssertFalse(NotificationPermissionAccess(.notDetermined).canRegister)
        XCTAssertFalse(NotificationPermissionAccess(.denied).canRegister)
        XCTAssertFalse(NotificationPermissionAccess(.ephemeral).canRegister)
        XCTAssertFalse(NotificationPermissionAccess.checking.canRegister)
    }

    func testReturningFromSettingsUsesTheCurrentAuthorization() {
        XCTAssertEqual(NotificationPermissionAccess(.notDetermined), .canAsk)
        XCTAssertEqual(NotificationPermissionAccess(.denied), .settingsRequired)
        XCTAssertEqual(NotificationPermissionAccess(.authorized), .allowed)
        XCTAssertEqual(NotificationPermissionAccess(.denied), .settingsRequired)
    }

    func testLocalWithdrawalSuppressesForegroundPresentation() {
        XCTAssertFalse(NotificationPermissionAccess.mayPresent(sessionKey: nil,disabledKey: nil))
        XCTAssertFalse(NotificationPermissionAccess.mayPresent(sessionKey: "",disabledKey: "previous"))
        XCTAssertFalse(NotificationPermissionAccess.mayPresent(sessionKey: "current",disabledKey: "current"))
        XCTAssertTrue(NotificationPermissionAccess.mayPresent(sessionKey: "current",disabledKey: "previous"))
    }
}
