#if DEBUG
import SwiftUI
import XCTest
import WebKit
@testable import Schoolday

final class OfflineWorldTests: XCTestCase {
    @MainActor
    func testBundledCheckpointSurvivesNewBrowser() async throws {
        guard let document = Bundle.main.url(forResource: "OfflineWorld", withExtension: "html") else {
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

        var didSave = false
        for staged in [false, true, true] {
            let fixture = LiveSchooldayView.NavigationFixture(document: staged ? document : nil)
            defer { fixture.connect = nil; fixture.games = nil }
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
            didSave = true
        }
    }
}
#endif
