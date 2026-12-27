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
        for status in [401] {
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
        let statuses: [Int?] = [nil, 403, 429, 503]
        for status in statuses {
            XCTAssertEqual(LiveSessionValidation.failure(mode: .restoring, expectedToken: "saved",
                currentToken: "saved", restoring: false, cancelled: false, status: status,
                expiresAt: 100, now: 99), .retry)
            XCTAssertEqual(LiveSessionValidation.failure(mode: .restoring, expectedToken: "saved",
                currentToken: "saved", restoring: false, cancelled: false, status: status,
                expiresAt: 100, now: 100), .retire)
        }
    }

    func testBoundedRecoveryDelayAndResponseIdentity() {
        XCTAssertEqual([0,1,2,3,4,5,50].map { LiveSessionValidation.retryDelay(failures: $0, random: 0) },
                       [60,2,4,8,16,24,24].map { UInt64($0) * 1_000_000_000 })
        XCTAssertEqual(LiveSessionValidation.retryDelay(failures: 1, random: 0.5), 2_250_000_000)
        for failures in [5,50] {
            XCTAssertEqual(LiveSessionValidation.retryDelay(failures: failures, random: 0), 24_000_000_000)
            XCTAssertEqual(LiveSessionValidation.retryDelay(failures: failures, random: 0.5), 27_000_000_000)
            XCTAssertEqual(LiveSessionValidation.retryDelay(failures: failures, random: 1), 30_000_000_000)
        }
        XCTAssertTrue(LiveSessionValidation.matchesResponse(expectedToken: "saved", expectedAccount: nil,
            token: "saved", account: "account", expiresAt: 100, now: 10))
        XCTAssertFalse(LiveSessionValidation.matchesResponse(expectedToken: "saved", expectedAccount: "account",
            token: "different", account: "account", expiresAt: 100, now: 10))
        XCTAssertFalse(LiveSessionValidation.matchesResponse(expectedToken: "saved", expectedAccount: "account",
            token: "saved", account: "other", expiresAt: 100, now: 10))
        XCTAssertFalse(LiveSessionValidation.matchesResponse(expectedToken: "saved", expectedAccount: "account",
            token: "saved", account: "account", expiresAt: 10, now: 10))
    }

    func testKeychainUnavailableIsNotMissing() {
        let token = String(repeating: "a", count: 64)
        XCTAssertEqual(LiveSessionValidation.storedRead(notFound: false, success: true, token: token), .saved(token))
        XCTAssertEqual(LiveSessionValidation.storedRead(notFound: true, success: false, token: nil), .missing)
        XCTAssertEqual(LiveSessionValidation.storedRead(notFound: false, success: false, token: nil), .unavailable)
        XCTAssertEqual(LiveSessionValidation.storedRead(notFound: false, success: true, token: "malformed"), .unavailable)
    }
}
