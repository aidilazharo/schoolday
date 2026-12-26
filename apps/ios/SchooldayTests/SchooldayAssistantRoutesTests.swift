import XCTest
@testable import Schoolday

final class SchooldayAssistantRoutesTests: XCTestCase {
    @MainActor func testScopeAndMonotonicExpiry() {
        let r = SchooldayAssistantRequest(destination: .quiz, accountScope: "a", createdAt: 100)
        XCTAssertTrue(r.valid(for: "a", now: 129.9))
        XCTAssertFalse(r.valid(for: "a", now: 130))
        XCTAssertFalse(r.valid(for: "a", now: 99))
        XCTAssertFalse(r.valid(for: nil, now: 101))
        XCTAssertFalse(r.valid(for: "b", now: 101))
        XCTAssertFalse(r.valid(for: "a", now: .infinity))
        XCTAssertEqual(r.destination.category, "Learn")
        XCTAssertEqual(SchooldayAssistantDestination.support.category, "Me")
    }

    @MainActor func testOneShotAndNoAccount() {
        let nav = SchooldayAssistantNavigation()
        nav.offer(.quiz, scope: nil)
        XCTAssertNil(nav.request)
        nav.offer(.quiz, scope: "a")
        let first = nav.request
        XCTAssertEqual(first?.destination, .quiz)
        nav.offer(.support, scope: "b")
        nav.clear(first)
        XCTAssertEqual(nav.request?.destination, .support)
        nav.clear(nav.request)
        XCTAssertNil(nav.request)
    }

    @MainActor func testIntentsPerformWithoutReturningAccountData() async throws {
        _ = try await OpenSchooldayQuiz().perform()
        _ = try await OpenSchooldaySupport().perform()
        SchooldayAssistantNavigation.shared.clear()
    }
}
