#if DEBUG
import Security
import SwiftUI
import XCTest
import WebKit
@testable import Schoolday

final class OfflineWorldTests: XCTestCase {
    func testStudentAssertionRejectsExpiredSwitchedAndModifiedGrants() throws {
        let attributes = [kSecAttrKeyType: kSecAttrKeyTypeRSA, kSecAttrKeySizeInBits: 2048] as CFDictionary
        let key = try XCTUnwrap(SecKeyCreateRandomKey(attributes,nil))
        let pub = try XCTUnwrap(SecKeyCopyPublicKey(key))
        let pin = try XCTUnwrap(SecKeyCopyExternalRepresentation(pub,nil)) as Data
        let challenge = String(repeating: "a", count: 64)
        let now: Int64 = 1_800_000_000_000
        let message = "world-offline-v1.\(challenge).\(now).\(now+30000)"
        let proof = try XCTUnwrap(SecKeyCreateSignature(key,.rsaSignatureMessagePKCS1v15SHA256,Data(message.utf8) as CFData,nil)) as Data
        let grant = WorldAssertion(message:message,signature:proof.base64EncodedString())
        XCTAssertEqual(grant.duration(challenge: challenge, pin: pin, now: now),30_000_000_000)
        XCTAssertNil(grant.duration(challenge: challenge, pin: pin, now: now+30000))
        XCTAssertNil(grant.duration(challenge: challenge, pin: pin, now: now-1))
        XCTAssertNil(grant.duration(challenge: String(repeating:"b",count:64), pin: pin, now: now))
        XCTAssertNil(WorldAssertion(message:message,signature:"AAAA").duration(challenge:challenge,pin:pin,now:now))
    }

    @MainActor
    func testWorldHostDoesNotLoadFromDocumentAlone() {
        let view = OfflineWorldView(document:URL(fileURLWithPath:"/fake/index.html"))
        let browser = view.makeBrowser(delegate:view.makeCoordinator())
        XCTAssertNil((browser as? WorldBrowser)?.pendingDocument)
        XCTAssertNil(browser.url)
    }

    @MainActor
    func testSignedStudentLaunchAndSessionIsolation() async throws {
        guard let document = SchooldayWorldBundle.document else {
            throw XCTSkip("Internal World document is absent in non-staged builds")
        }
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "checkpoint", withExtension: "js"))
        let driver = try String(contentsOf: url, encoding: .utf8)
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .first { $0.activationState == .foregroundActive })
        let previousKeyWindow = scene.windows.first { $0.isKeyWindow }
        defer { previousKeyWindow?.makeKey() }

        func descendant<T: UIView>(_ type: T.Type, in view: UIView) -> T? {
            if let match = view as? T { return match }
            for child in view.subviews {
                if let match = descendant(type, in: child) { return match }
            }
            return nil
        }

        let attributes = [kSecAttrKeyType: kSecAttrKeyTypeRSA, kSecAttrKeySizeInBits: 2048] as CFDictionary
        let key = try XCTUnwrap(SecKeyCreateRandomKey(attributes,nil))
        let pub = try XCTUnwrap(SecKeyCopyPublicKey(key))
        let pin = try XCTUnwrap(SecKeyCopyExternalRepresentation(pub,nil)) as Data
        var challenges = Set<String>()
        var didSave = false
        for staged in [false, true, true] {
            let fixture = LiveSchooldayView.NavigationFixture(document: staged ? document : nil)
            var sent: [String] = []
            fixture.actor = didSave ? "second" : "student"
            fixture.world = WorldTransport(testPin:pin) { actor,body in
                let op = try XCTUnwrap(body["type"] as? String)
                sent.append(actor+"."+op)
                func encode(_ value: [String:Any]) throws -> Data {
                    try JSONSerialization.data(withJSONObject:value)
                }
                if op == "offline" {
                    let nonce = try XCTUnwrap(body["challenge"] as? String)
                    XCTAssertEqual(nonce.count,64)
                    XCTAssertTrue(challenges.insert(nonce).inserted)
                    guard ["student","second","expired","short"].contains(actor) else {
                        throw URLError(.userAuthenticationRequired)
                    }
                    let start = Int64(Date().timeIntervalSince1970*1000) - (actor == "expired" ? 61000 : 0)
                    let end = start + (actor == "short" ? 3500 : 60000)
                    let message = "world-offline-v1.\(nonce).\(start).\(end)"
                    let proof = try XCTUnwrap(SecKeyCreateSignature(key,.rsaSignatureMessagePKCS1v15SHA256,Data(message.utf8) as CFData,nil)) as Data
                    return try encode(["message":message,"signature":proof.base64EncodedString()])
                }
                let room = "00000000-0000-4000-8000-000000000090"
                if op == "panel" {
                    let item: [String:Any] = ["room":room,"seat":0,"role":actor,"granted":true,"paused":false,
                        "until":Int64(1800000000000),"reports":[["report":"7","reason":"safety"]]]
                    return try encode(["items":[item]])
                }
                XCTAssertEqual(body["room"] as? String,room)
                if actor != "student" { XCTAssertEqual(body["seat"] as? Int,0) }
                switch (actor,op) {
                case ("guardian","revoke"): XCTAssertEqual(body["scope"] as? String,"world-private-v1")
                case ("teacher","pause"), ("student","block"): break
                case ("teacher","review"):
                    XCTAssertEqual(body["decision"] as? String,"upheld")
                    XCTAssertEqual(body["report"] as? String,"7")
                case ("student","report"): XCTAssertEqual(body["reason"] as? String,"safety")
                default: XCTFail("Unexpected World control")
                }
                return try encode(["ok":true])
            }
            defer { fixture.world.actions.removeAll(); fixture.connect = nil; fixture.games = nil }
            let host = UIHostingController(rootView: LiveSchooldayView(fixture: fixture))
            let window = UIWindow(windowScene: scene)
            window.frame = scene.coordinateSpace.bounds
            window.rootViewController = host
            window.makeKeyAndVisible()
            defer { window.isHidden = true; window.rootViewController = nil }
            window.layoutIfNeeded()
            XCTAssertTrue(host.view.window === window)
            // SwiftUI can apply the same accessibility identifier to a container.
            // Locate the concrete control even when an ancestor has that identifier.
            @MainActor func launcher() -> WorldLaunchButton? {
                descendant(WorldLaunchButton.self, in: window)
            }
            @MainActor func tappableLauncher() -> WorldLaunchButton? {
                guard let button = launcher(), button.isEnabled, button.window === window,
                      !button.bounds.isEmpty else { return nil }
                let point = button.convert(CGPoint(x: button.bounds.midX, y: button.bounds.midY), to: window)
                guard let target = window.hitTest(point, with: nil),
                      target === button || target.isDescendant(of: button) else { return nil }
                return button
            }
            let navigationDeadline = Date().addingTimeInterval(15)
            while fixture.connect == nil && Date() < navigationDeadline {
                try await Task.sleep(nanoseconds: 100_000_000)
            }
            XCTAssertNil(launcher())
            XCTAssertNil(fixture.games)
            try XCTUnwrap(fixture.connect)()
            while fixture.games == nil && Date() < navigationDeadline {
                try await Task.sleep(nanoseconds: 100_000_000)
            }
            try XCTUnwrap(fixture.games)()
            while !fixture.reachedGames && Date() < navigationDeadline {
                try await Task.sleep(nanoseconds: 100_000_000)
            }
            XCTAssertTrue(fixture.reachedGames)
            window.layoutIfNeeded()
            XCTAssertEqual(fixture.document != nil, staged)
            XCTAssertFalse(host.view.bounds.isEmpty)
            guard staged else {
                XCTAssertNil(launcher())
                XCTAssertNil(descendant(WorldBrowser.self, in: window))
                continue
            }
            @MainActor func waitFor(line: UInt = #line, _ ready: () -> Bool) async throws {
                let end = Date().addingTimeInterval(12)
                while !ready() && Date() < end { try await Task.sleep(nanoseconds:100_000_000) }
                if !ready() { XCTFail("World fixture timeout at \(line), actor \(fixture.actor), denials \(fixture.world.deniedCount), last request \(sent.last ?? "none"), scene \(scene.activationState.rawValue)"); throw URLError(.timedOut) }
            }
            @MainActor func select(_ actor: String) async throws {
                let previous = launcher()
                fixture.actor = actor
                try await waitFor { tappableLauncher() != nil && launcher() !== previous && descendant(WorldBrowser.self,in:window) == nil }
            }
            @MainActor func deny(_ actor: String) async throws {
                try await select(actor)
                let before = fixture.world.deniedCount
                try XCTUnwrap(tappableLauncher()).sendActions(for:.touchUpInside)
                try await waitFor { fixture.world.deniedCount == before+1 }
                XCTAssertEqual(sent.last,actor+".offline")
                XCTAssertNil(descendant(WorldBrowser.self,in:window))
            }
            @MainActor func invoke(_ label: String,_ op: String) async throws {
                try await waitFor { fixture.world.actions[label] != nil }
                let before = sent.count
                try XCTUnwrap(fixture.world.actions[label])()
                try await waitFor { sent.count > before && sent.last == fixture.actor+".panel" }
                XCTAssertEqual(sent[before],fixture.actor+"."+op)
            }
            if !didSave {
                for actor in ["adult","guest","expired","revoked","guardian"] { try await deny(actor) }
                try await invoke("Check my World controls","panel")
                try await invoke("Withdraw World consent","revoke")
                try await deny("teacher")
                try await invoke("Check my World controls","panel")
                try await invoke("Pause access","pause")
                try await invoke("Uphold","review")
                try await select("student")
                try await invoke("Check my World controls","panel")
                try await invoke("Report safety concern","report")
                try await invoke("Block other player","block")
                try await select("short")
                try XCTUnwrap(tappableLauncher()).sendActions(for:.touchUpInside)
                try await waitFor { descendant(WorldBrowser.self,in:window) != nil }
                try await waitFor { descendant(WorldBrowser.self,in:window) == nil && tappableLauncher() != nil }
                try await select("student")
            }
            let entryDeadline = Date().addingTimeInterval(10)
            while tappableLauncher() == nil && Date() < entryDeadline {
                try await Task.sleep(nanoseconds: 100_000_000)
            }
            let button = try XCTUnwrap(launcher(), "World launcher missing from Games")
            XCTAssertEqual(button.currentTitle, "Play Schoolday World offline")
            XCTAssertNotNil(tappableLauncher(), "Games launcher is covered or disabled")
            XCTAssertNil(descendant(WorldBrowser.self, in: window))
            button.sendActions(for: .touchUpInside)
            while descendant(WorldBrowser.self, in: window) == nil && Date() < entryDeadline {
                try await Task.sleep(nanoseconds: 100_000_000)
            }
            let browser = try XCTUnwrap(descendant(WorldBrowser.self, in: window))
            let reopen = didSave
            let deadline = Date().addingTimeInterval(60)
            var state = ""
            repeat {
                try await Task.sleep(nanoseconds: 150_000_000)
                guard !browser.isLoading, browser.url == document else { continue }
                state = try await browser.evaluateJavaScript(driver + "(\(reopen))") as? String ?? ""
                if state == "passed" { break }
            } while Date() < deadline
            XCTAssertEqual(state, "passed", "World reopen=\(reopen)")
            guard state == "passed" else { return }
            XCTAssertEqual(sent.last, (didSave ? "second" : "student")+".offline")
            try await deny("revoked")
            didSave = true
        }
    }
}
#endif
