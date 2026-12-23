import XCTest
@testable import Schoolday

final class SubgroupSearchTests: XCTestCase {
    func testCategoryOnlyMatchesSubgroupRows() {
        XCTAssertTrue(matchesSubgroupKind(id:"subgroup-a", kind:"research", query:" ReSea "))
        XCTAssertFalse(matchesSubgroupKind(id:"community-a", kind:"research", query:"research"))
        XCTAssertFalse(matchesSubgroupKind(id:"subgroup-b", kind:"class", query:"research"))
        XCTAssertFalse(matchesSubgroupKind(id:"subgroup-a", kind:"research", query:" "))
    }
}
