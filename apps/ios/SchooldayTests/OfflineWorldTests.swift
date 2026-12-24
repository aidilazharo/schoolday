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
        let window = UIWindow(frame: UIScreen.main.bounds)
        defer { window.isHidden = true; window.rootViewController = nil }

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
            window.rootViewController = host
            window.isHidden = false
            defer { window.rootViewController = nil }
            host.view.layoutIfNeeded()
            let buttons = { () -> UIButton? in
                func launcher(_ view: UIView) -> UIButton? {
                    if view.accessibilityIdentifier == "games.world" { return view as? UIButton }
                    for child in view.subviews {
                        if let found = launcher(child) { return found }
                    }
                    return nil
                }
                return launcher(host.view)
            }
            let navigationDeadline = Date().addingTimeInterval(15)
            while fixture.connect == nil && Date() < navigationDeadline {
                try await Task.sleep(nanoseconds: 100_000_000)
            }
            XCTAssertNil(buttons())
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
            guard staged else {
                XCTAssertNil(buttons())
                XCTAssertNil(descendant(WorldBrowser.self, in: host.view))
                continue
            }
            let entryDeadline = Date().addingTimeInterval(10)
            while buttons() == nil && Date() < entryDeadline {
                try await Task.sleep(nanoseconds: 100_000_000)
            }
            let button = try XCTUnwrap(buttons())
            XCTAssertNil(descendant(WorldBrowser.self, in: host.view))
            button.sendActions(for: .touchUpInside)
            while descendant(WorldBrowser.self, in: host.view) == nil && Date() < entryDeadline {
                try await Task.sleep(nanoseconds: 100_000_000)
            }
            let browser = try XCTUnwrap(descendant(WorldBrowser.self, in: host.view))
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
