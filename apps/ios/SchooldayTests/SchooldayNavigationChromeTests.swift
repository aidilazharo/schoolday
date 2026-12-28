import XCTest
@testable import Schoolday

final class SchooldayNavigationChromeTests: XCTestCase {
    func testLiquidGlassOnlyOnSupportedSystems() {
        XCTAssertEqual(SchooldayNavigationStyle.resolve(supportsGlass: true, reduceTransparency: false), .glass)
        XCTAssertEqual(SchooldayNavigationStyle.resolve(supportsGlass: false, reduceTransparency: false), .material)
    }

    func testReduceTransparencyTakesPrecedence() {
        for supportsGlass in [false, true] {
            XCTAssertEqual(SchooldayNavigationStyle.resolve(supportsGlass: supportsGlass, reduceTransparency: true), .solid)
        }
    }
}
