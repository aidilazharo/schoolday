import XCTest
@testable import Schoolday

final class LiveActivityTests: XCTestCase {
    func testGenericProgressClampsValues() {
        let state=SchooldayActivityAttributes.ContentState(completed: 8,total: 3)
        XCTAssertEqual(state.completed,3)
        XCTAssertEqual(state.progressText,"3/3")
        XCTAssertEqual(SchooldayActivityAttributes.ContentState(completed:-1,total:3).completed,0)
        XCTAssertEqual(SchooldayActivityAttributes.ContentState(completed:4,total:-2).total,0)
    }
    func testAttributesRoundTripAndNavigation() throws {
        let value=SchooldayActivityAttributes(kind:.assessment,owner:UUID(),started:Date())
        let decoded=try JSONDecoder().decode(SchooldayActivityAttributes.self,from:JSONEncoder().encode(value))
        XCTAssertEqual(decoded.kind,.assessment)
        XCTAssertEqual(decoded.owner,value.owner)
        XCTAssertEqual(decoded.url?.absoluteString,"schoolday://activity/assessment")
    }
    func testTimerPayloadContainsNoAccountInformation() throws {
        let state=SchooldayActivityAttributes.ContentState(deadline:Date(),status:"Studying")
        let data=try JSONEncoder().encode(state)
        let json=try XCTUnwrap(JSONSerialization.jsonObject(with:data) as? [String:Any])
        XCTAssertEqual(Set(json.keys),Set(["completed","total","deadline","status"]))
    }

    func testApprovedPhasesRoundTripWithoutChangingExistingCopy() throws {
        for value in ["Studying", "Practising", "Question ready", "Uploading", "Validating", "Sending"] {
            let state=SchooldayActivityAttributes.ContentState(status:value)
            let decoded=try JSONDecoder().decode(
                SchooldayActivityAttributes.ContentState.self, from:JSONEncoder().encode(state)
            )
            XCTAssertEqual(decoded.progressText,value)
        }
    }

    func testUnexpectedTextIsNotEncodedOrShown() throws {
        let fixture="Private message for Fixture User"
        let state=SchooldayActivityAttributes.ContentState(status:fixture)
        XCTAssertEqual(state.progressText,"")
        XCTAssertFalse(String(decoding:try JSONEncoder().encode(state),as:UTF8.self).contains(fixture))
    }

    func testRestoredPayloadReappliesPrivacyAndProgressBounds() throws {
        let encoded=Data(#"{"completed":99,"total":2,"status":"Fixture school name"}"#.utf8)
        let decoded=try JSONDecoder().decode(SchooldayActivityAttributes.ContentState.self,from:encoded)
        XCTAssertEqual(decoded.status,"")
        XCTAssertEqual(decoded.progressText,"2/2")
        XCTAssertNil(decoded.deadline)
    }

    func testExpiredTimerShowsEndedEvenBeforeSystemMarksItStale() {
        let deadline = Date(timeIntervalSince1970: 1_000)
        let state = SchooldayActivityAttributes.ContentState(deadline: deadline, status: "Studying")
        typealias Display = SchooldayActivityAttributes.PublicPresentation
        XCTAssertEqual(Display(state: state, isStale: false, now: deadline.addingTimeInterval(-1)), .countdown(deadline))
        XCTAssertEqual(Display(state: state, isStale: true, now: deadline.addingTimeInterval(-1)), .openApp)
        XCTAssertEqual(Display(state: state, isStale: false, now: deadline), .ended)
        XCTAssertEqual(Display(state: state, isStale: true, now: deadline.addingTimeInterval(1)), .ended)
    }

    func testStaleNonTimerNeverPresentsOldProgressOrPhase() {
        let now = Date(timeIntervalSince1970: 1_000)
        typealias Display = SchooldayActivityAttributes.PublicPresentation
        let progress = SchooldayActivityAttributes.ContentState(completed: 8, total: 3, status: "Uploading")
        XCTAssertEqual(Display(state: progress, isStale: false, now: now), .progress(completed: 3, total: 3))
        XCTAssertEqual(Display(state: progress, isStale: true, now: now), .openApp)
        let phase = SchooldayActivityAttributes.ContentState(status: "Question ready")
        XCTAssertEqual(Display(state: phase, isStale: false, now: now), .status("Question ready"))
        XCTAssertEqual(Display(state: phase, isStale: true, now: now), .openApp)
        let privatePhase = SchooldayActivityAttributes.ContentState(status: "Private fixture")
        XCTAssertEqual(Display(state: privatePhase, isStale: false, now: now), .status("Active"))
    }
}
