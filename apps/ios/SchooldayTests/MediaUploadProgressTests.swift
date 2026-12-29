import XCTest
@testable import Schoolday

final class MediaUploadProgressTests: XCTestCase {
    @MainActor func testActualCountsAreBoundedMonotonicAndDoNotConfirmDelivery() {
        var seen: [MediaUploadProgress] = []
        let observer = MediaUploadObserver(total: 1_000) { seen.append($0) }
        observer.record(sent: 100, expected: 1_000)
        observer.record(sent: 99, expected: 1_000)
        observer.record(sent: 200, expected: 999)
        observer.record(sent: 1_001, expected: 1_000)
        observer.record(sent: 105, expected: 1_000)
        observer.record(sent: 550, expected: -1)
        observer.record(sent: 1_000, expected: 1_000)
        XCTAssertEqual(seen.map(\.sent), [100, 550, 1_000])
        XCTAssertEqual(seen.map(\.percent), [10, 55, 100])
        XCTAssertEqual(seen.last?.fraction, 1)
        XCTAssertEqual(seen.last?.label, "Waiting for server confirmation…")
    }

    @MainActor func testRetiredObserverRejectsLateCallbacks() {
        var seen: [MediaUploadProgress] = []
        let observer = MediaUploadObserver(total: 200) { seen.append($0) }
        observer.record(sent: 50, expected: 200)
        observer.finish()
        observer.record(sent: 200, expected: 200)
        XCTAssertEqual(seen.map(\.sent), [50])
    }

    func testPublicUploadConfirmationIsGenericAndDoesNotClaimDelivery() {
        let state = SchooldayActivityAttributes.ContentState(status: "Confirming upload")
        XCTAssertEqual(state.progressText, "Confirming upload")
        XCTAssertEqual(state.completed, 0)
        XCTAssertEqual(state.total, 0)
    }
}
