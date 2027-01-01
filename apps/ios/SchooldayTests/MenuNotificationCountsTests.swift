import XCTest
@testable import Schoolday
final class MenuNotificationCountsTests: XCTestCase {
    func testAccountScopeAndPositiveCounts() {
        let data=MenuNotificationCounts(accountId:"a",counts:["Chats":3,"Games":0,"Calls":101,"Friends":-1,"Other":8])
        XCTAssertEqual(data.badge(for:"Chats",account:"a"),"3")
        XCTAssertEqual(data.badge(for:"Calls",account:"a"),"99+")
        XCTAssertNil(data.badge(for:"Games",account:"a"))
        XCTAssertNil(data.badge(for:"Friends",account:"a"))
        XCTAssertNil(data.badge(for:"Other",account:"a"))
        XCTAssertNil(data.badge(for:"Chats",account:"b"))
    }
}
