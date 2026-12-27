import XCTest
import UserNotifications

final class NotificationBrandingPolicyTests: XCTestCase {
    private func fixture(title: String = "Form 4 Amanah", body: String = NotificationBrandingPolicy.genericBody,
                         key: String = "smk", group: String = "subgroup-form4") -> UNMutableNotificationContent {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.threadIdentifier = group
        content.userInfo = ["logoKey": key, "conversationId": group]
        return content
    }

    func testKnownBrandedGroupUsesOnlyApprovedMetadata() {
        let request = fixture()
        XCTAssertEqual(NotificationBrandingPolicy.brand(for: request), .init(logoKey: "smk", conversation: "subgroup-form4"))
        for key in ["sk", "smk", "um"] {
            XCTAssertNotNil(NotificationBrandingPolicy.brand(for: fixture(key: key)))
        }
        for key in ["schoolday", "unknown", "https://fixture.invalid/logo"] {
            let old = fixture(key: key)
            XCTAssertNil(NotificationBrandingPolicy.brand(for: old))
            let fallback = NotificationBrandingPolicy.safeContent(old)
            XCTAssertEqual(fallback.title, old.title)
            XCTAssertTrue(fallback.userInfo.isEmpty)
            XCTAssertEqual(fallback.threadIdentifier, "")
        }
    }

    func testMalformedOrPrivatePayloadCannotBecomeCommunicationNotification() {
        for invalid in [
            fixture(title: "Schoolday"), fixture(title: "   "), fixture(title: "A\u{202E}B"),
            fixture(title: String(repeating: "😀", count: 61)),
            fixture(body: "Private message"), fixture(group: "private/path"),
            fixture(group: String(repeating: "a", count: 101)), fixture(group: "")
        ] {
            XCTAssertNil(NotificationBrandingPolicy.brand(for: invalid))
            XCTAssertEqual(NotificationBrandingPolicy.safeContent(invalid).body, NotificationBrandingPolicy.genericBody)
        }
        let extra = fixture()
        extra.userInfo["privateText"] = "Fixture secret"
        XCTAssertNil(NotificationBrandingPolicy.safeContent(extra).userInfo["privateText"])
        let wrongThread = fixture()
        wrongThread.threadIdentifier = "other"
        XCTAssertNil(NotificationBrandingPolicy.brand(for: wrongThread))
        let subtitle = fixture()
        subtitle.subtitle = "Private sender"
        XCTAssertNil(NotificationBrandingPolicy.brand(for: subtitle))
        XCTAssertEqual(NotificationBrandingPolicy.safeContent(subtitle).subtitle, "")
        let privateBody = fixture(body: "Private message")
        let safe = NotificationBrandingPolicy.safeContent(privateBody)
        XCTAssertEqual(safe.title, "Schoolday")
        XCTAssertEqual(safe.threadIdentifier, "")
        XCTAssertTrue(safe.userInfo.isEmpty)
    }

    func testTimeoutAndLateCallbackNeverCompleteAnotherRequest() {
        let gate = NotificationCompletionGate()
        var delivered = [String]()
        let first = gate.begin(fallback: fixture(title: "First")) { delivered.append($0.title) }
        gate.finish(id: first)
        let second = gate.begin(fallback: fixture(title: "Second")) { delivered.append($0.title) }
        gate.finish(id: first, content: fixture(title: "Late first"))
        XCTAssertEqual(delivered, ["First"])
        gate.finish(id: second, content: fixture(title: "Second complete"))
        gate.finish()
        XCTAssertEqual(delivered, ["First", "Second complete"])
    }

    func testOverlappingRequestFallsBackOnceAndCannotStealNewCompletion() {
        let gate = NotificationCompletionGate()
        var delivered = [String]()
        let first = gate.begin(fallback: fixture(title: "First")) { delivered.append($0.title) }
        let second = gate.begin(fallback: fixture(title: "Second")) { delivered.append($0.title) }
        gate.finish(id: first, content: fixture(title: "Wrong"))
        gate.finish()
        gate.finish(id: second)
        XCTAssertEqual(delivered, ["First", "Second"])
    }

    func testActualExtensionSourceAndBundledLogoCompileInTestTarget() {
        XCTAssertEqual(Set(InstitutionLogoData.encoded.keys), Set(["sk", "smk", "um"]))
        for data in InstitutionLogoData.encoded.values {
            XCTAssertFalse((Data(base64Encoded: data) ?? Data()).isEmpty)
        }
        // Instantiation does not invoke APNs, donate an intent or need signing.
        _ = NotificationService()
    }
}
