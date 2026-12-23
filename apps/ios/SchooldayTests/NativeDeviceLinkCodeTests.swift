import XCTest
@testable import Schoolday
final class NativeDeviceLinkCodeTests:XCTestCase {
    func testOnlyExactBrowserPrefixAndChallenge(){
        let challenge=String(repeating:"a",count:64)
        XCTAssertTrue(NativeDeviceLinkCode.valid(challenge))
        XCTAssertEqual(NativeDeviceLinkCode.scanned("schoolday-device-link:v1:"+challenge),challenge)
        for value in [challenge,"schoolday-device-link:v2:"+challenge,"schoolday-device-link:v1:"+challenge.uppercased(),"schoolday-device-link:v1:"+challenge+"\n","schoolday-device-link:v1:"+String(challenge.dropLast()),"12345678-1234-1234-1234-123456789abc."+challenge,"https://example.invalid/"+challenge]{
            XCTAssertNil(NativeDeviceLinkCode.scanned(value))
        }
    }
}
