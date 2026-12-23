import XCTest
@testable import Schoolday

final class LivePilotNavigationTests: XCTestCase {
    func testAllowsApprovedPilotRoutes() {
        for id in ["Chats", "Institutions", "Profile", "Quiz", "Games", "Calls", "Friends", "Rankings", "Rewards", "Certificates", "Portfolio", "Career", "FamilyControls", "Security", "Support", "Courses", "Materials", "Assignments", "Grades", "Research"] { XCTAssertTrue(LivePilotNavigation.allows(id), id) }
    }
    func testRejectsDeferredAndUnknownRoutes() {
        for id in ["Gate", "Escrow", "GroupSettings", "StudyToPlay", "Offline", "Classroom", "Alerts", "Voting", "Unknown", "", "chats"] { XCTAssertFalse(LivePilotNavigation.allows(id), id) }
    }
}
