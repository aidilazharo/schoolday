import XCTest
@testable import Schoolday

final class RoomAttachmentValidationTests: XCTestCase {
    func testBoundedSupportedHeaders() {
        XCTAssertTrue(RoomAttachmentValidation.valid(Data("%PDF-1.4".utf8),type:"application/pdf"))
        XCTAssertTrue(RoomAttachmentValidation.valid(Data("0000ftyp0000".utf8),type:"video/mp4"))
        XCTAssertTrue(RoomAttachmentValidation.valid(Data("0000ftyp0000".utf8),type:"video/quicktime"))
        XCTAssertFalse(RoomAttachmentValidation.valid(Data("fake".utf8),type:"application/pdf"))
        XCTAssertFalse(RoomAttachmentValidation.valid(Data("0000ftyp".utf8),type:"video/mp4"))
        XCTAssertFalse(RoomAttachmentValidation.valid(Data("0000ftyp0000".utf8),type:"video/avi"))
        XCTAssertFalse(RoomAttachmentValidation.valid(Data(),type:"application/pdf"))
        XCTAssertFalse(RoomAttachmentValidation.valid(Data("%PDF-".utf8)+Data(repeating:0,count:10*1024*1024),type:"application/pdf"))
    }
}
