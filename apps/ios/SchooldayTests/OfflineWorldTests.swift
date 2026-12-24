#if DEBUG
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
        let world = OfflineWorldView(document: document)
        let delegate = world.makeCoordinator()
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = UIViewController()
        window.isHidden = false
        defer { window.isHidden = true }
        for reopen in [false, true] {
            let browser = world.makeBrowser(delegate: delegate)
            browser.frame = window.bounds
            window.rootViewController?.view.addSubview(browser)
            defer {
                OfflineWorldView.dismantleUIView(browser, coordinator: delegate)
                browser.removeFromSuperview()
            }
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
        }
    }
}
#endif
