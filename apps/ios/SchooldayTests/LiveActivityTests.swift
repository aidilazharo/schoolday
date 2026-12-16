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
}
