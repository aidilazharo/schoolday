import AVFoundation
import XCTest
@testable import Schoolday

final class ChatCameraAccessTests: XCTestCase {
    func testMissingCameraNeverPromptsEvenWithUndeterminedPermission() {
        let statuses: [AVAuthorizationStatus] = [.notDetermined, .authorized, .denied, .restricted]
        for status in statuses {
            XCTAssertEqual(ChatCameraAccess(available: false, authorization: status), .unavailable)
        }
    }

    func testOnlyUndeterminedPermissionCanPrompt() {
        XCTAssertEqual(ChatCameraAccess(available: true, authorization: .notDetermined), .ask)
        XCTAssertEqual(ChatCameraAccess(available: true, authorization: .authorized), .present)
        XCTAssertEqual(ChatCameraAccess(available: true, authorization: .denied), .settings)
        XCTAssertEqual(ChatCameraAccess(available: true, authorization: .restricted), .restricted)
    }

    func testDashboardDescribesOnlyContextualCameraAccess() {
        XCTAssertTrue(ChatCameraAccess(available: true, authorization: .authorized).permissionLabel.contains("only when"))
        XCTAssertTrue(ChatCameraAccess(available: true, authorization: .notDetermined).permissionLabel.contains("explicitly"))
        XCTAssertTrue(ChatCameraAccess(available: true, authorization: .denied).permissionLabel.contains("Settings"))
        XCTAssertTrue(ChatCameraAccess(available: false, authorization: .authorized).permissionLabel.contains("Unavailable"))
    }
}
