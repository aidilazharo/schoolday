import XCTest
@testable import Schoolday

final class EncryptedEnvelopeTests: XCTestCase {
    func testOnlyCanonicalLowercaseHexEnvelopes() {
        for value in [String(repeating:"ab",count:29),String(repeating:"ab",count:4124),String(repeating:"0123456789abcdef",count:4)] { XCTAssertTrue(isEncryptedEnvelope(value)) }
        for value in [String(repeating:"ab",count:28),String(repeating:"a",count:59),String(repeating:"ab",count:4125),String(repeating:"AB",count:29),String(repeating:"private",count:10),String(repeating:"a",count:59)+"\n",String(repeating:"a",count:58)+"\r\n",String(repeating:"é",count:30),String(repeating:"０",count:58)] { XCTAssertFalse(isEncryptedEnvelope(value)) }
    }
}
