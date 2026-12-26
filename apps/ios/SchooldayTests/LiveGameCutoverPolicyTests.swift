import XCTest
@testable import Schoolday

final class LiveGameCutoverPolicyTests: XCTestCase {
    func testOnlyPreCutoverAllowsNewLegacyGames() {
        XCTAssertTrue(LiveGameCutoverPolicy.allowsNewLegacyGame(cutover: false, capability: true))
        XCTAssertTrue(LiveGameCutoverPolicy.allowsNewLegacyGame(cutover: false, capability: nil))
        XCTAssertFalse(LiveGameCutoverPolicy.allowsNewLegacyGame(cutover: false, capability: false))
        let capabilities: [Bool?] = [true, false, nil]
        for capability in capabilities {
            XCTAssertFalse(LiveGameCutoverPolicy.allowsNewLegacyGame(cutover: true, capability: capability))
        }
    }
}
