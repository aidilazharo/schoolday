import XCTest
@testable import Schoolday

final class LiveSessionValidationTests: XCTestCase {
    func testOnlyAnActiveNonCancelledRestoreCanInstallAResponse() {
        XCTAssertTrue(LiveSessionValidation.canApply(mode: .restoring, expectedToken: "saved",
            currentToken: nil, restoring: true, storedToken: "saved", cancelled: false))
        XCTAssertFalse(LiveSessionValidation.canApply(mode: .restoring, expectedToken: "saved",
            currentToken: nil, restoring: true, storedToken: "replacement", cancelled: false))
        XCTAssertTrue(LiveSessionValidation.canApply(mode: .active, expectedToken: "saved",
            currentToken: "saved", restoring: false, cancelled: false))
        XCTAssertFalse(LiveSessionValidation.canApply(mode: .restoring, expectedToken: "saved",
            currentToken: "replacement", restoring: true, cancelled: false))
        XCTAssertFalse(LiveSessionValidation.canApply(mode: .restoring, expectedToken: "saved",
            currentToken: nil, restoring: false, cancelled: false))
        XCTAssertFalse(LiveSessionValidation.canApply(mode: .active, expectedToken: "saved",
            currentToken: "saved", restoring: false, cancelled: true))
    }

    func testCurrentRevocationRetiresButLateOrCancelledErrorsDoNot() {
        for status in [401, 403] {
            XCTAssertEqual(LiveSessionValidation.failure(mode: .active, expectedToken: "saved",
                currentToken: "saved", restoring: false, cancelled: false, status: status,
                expiresAt: 100, now: 10), .retire)
            XCTAssertEqual(LiveSessionValidation.failure(mode: .restoring, expectedToken: "saved",
                currentToken: "replacement", restoring: true, cancelled: false, status: status,
                expiresAt: 100, now: 10), .ignore)
            XCTAssertEqual(LiveSessionValidation.failure(mode: .restoring, expectedToken: "saved",
                currentToken: nil, restoring: true, cancelled: true, status: status,
                expiresAt: nil, now: 10), .ignore)
        }
    }

    func testTransientFailureKeepsAnUnexpiredSessionButNotAnExpiredSnapshot() {
        let statuses: [Int?] = [nil, 429, 503]
        for status in statuses {
            XCTAssertEqual(LiveSessionValidation.failure(mode: .restoring, expectedToken: "saved",
                currentToken: "saved", restoring: false, cancelled: false, status: status,
                expiresAt: 100, now: 99), .retry)
            XCTAssertEqual(LiveSessionValidation.failure(mode: .restoring, expectedToken: "saved",
                currentToken: "saved", restoring: false, cancelled: false, status: status,
                expiresAt: 100, now: 100), .retire)
        }
    }
}
