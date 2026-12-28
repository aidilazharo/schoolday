import XCTest

final class JoinedMetadataNavigationTests: XCTestCase {
    func testReadOnlyNavigationAndRetirement() throws {
#if targetEnvironment(simulator)
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["--schoolday-metadata-ui-fixture", "-AppleLanguages", "(en-GB)", "-AppleLocale", "en_GB"]
        app.launch()
        defer { app.terminate() }
        let header = app.staticTexts["Offline joined groups"]
        XCTAssertTrue(header.waitForExistence(timeout: 30))
        let alpha = "Synthetic fixture alpha", beta = "Synthetic fixture beta"

        func control(_ id: String) {
            let button = app.buttons[id]
            XCTAssertTrue(button.waitForExistence(timeout: 10), app.debugDescription)
            XCTAssertTrue(button.isHittable, app.debugDescription)
            // The previous fixture placed its first row in the status bar.
            XCTAssertGreaterThanOrEqual(button.frame.minY, app.frame.minY + 44, app.debugDescription)
            button.tap()
        }

        func open(_ name: String) {
            control("fixture-seed")
            let state = app.staticTexts["fixture-state"], failure = app.staticTexts["fixture-failure"]
            // Distinguish a rejected real storage grant from a missing AX row.
            let seeded = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
                failure.exists || (state.exists && state.label == "Fixture row ready")
            }, object: nil)
            XCTAssertEqual(XCTWaiter.wait(for: [seeded], timeout: 10), .completed, app.debugDescription)
            XCTAssertFalse(failure.exists, failure.exists ? failure.label : "")
            XCTAssertEqual(state.label, "Fixture row ready")
            let row = app.buttons.matching(identifier: "offline-joined-room-row").firstMatch
            XCTAssertTrue(row.waitForExistence(timeout: 10), app.debugDescription)
            XCTAssertTrue(row.label.contains(name), row.label)
            XCTAssertTrue(row.label.contains("Synthetic fixture school"), row.label)
            row.tap()
            XCTAssertTrue(app.buttons["Back to saved groups"].waitForExistence(timeout: 10))
            XCTAssertTrue(app.staticTexts[name].exists)
            XCTAssertTrue(app.staticTexts["Synthetic fixture school"].exists)
            XCTAssertTrue(app.staticTexts["class"].exists)
            XCTAssertFalse(app.buttons["Send"].exists)
            XCTAssertFalse(app.buttons["Join"].exists)
            XCTAssertEqual(app.textFields.count, 0, "Metadata details must not expose editing or composition")
            XCTAssertFalse(app.staticTexts["fixture-failure"].exists)
        }

        func retired(_ oldName: String) {
            XCTAssertTrue(header.waitForExistence(timeout: 10))
            XCTAssertTrue(app.staticTexts["No currently authorized saved groups."].waitForExistence(timeout: 10))
            XCTAssertFalse(app.staticTexts[oldName].exists)
            XCTAssertFalse(app.buttons.matching(identifier: "offline-joined-room-row").firstMatch.exists)
            XCTAssertEqual(app.staticTexts["fixture-state"].label, "Fixture empty")
            XCTAssertFalse(app.buttons["Back to saved groups"].exists)
            XCTAssertFalse(app.staticTexts["fixture-failure"].exists)
        }

        open(alpha); control("fixture-expire"); retired(alpha)
        open(alpha); control("fixture-switch"); retired(alpha)
        open(beta); control("fixture-revoke"); retired(beta)
        open(beta); control("fixture-signout"); retired(beta)
        open(beta)
        let lifecycle = app.staticTexts["fixture-lifecycle"]
        XCTAssertTrue(lifecycle.waitForExistence(timeout: 10), app.debugDescription)
        let before = lifecycle.label.split(separator: "|")
        XCTAssertEqual(before.count, 2)
        let instance = String(before[0])
        let count = try XCTUnwrap(Int(before[1]))
        XCUIDevice.shared.press(.home)
        // Recent simulators can leave the app frontmost after Home. Activate
        // a different native app (without changing any settings) to drive
        // a real OS scene transition, not a synthetic fixture action.
        let settings = XCUIApplication(bundleIdentifier: "com.apple.Preferences")
        settings.activate()
        XCTAssertTrue(settings.wait(for: .runningForeground, timeout: 20))
        let observedBackground = app.wait(for: .runningBackground, timeout: 10) ||
            app.wait(for: .runningBackgroundSuspended, timeout: 10)
        let previousState = app.state
        app.activate()
        retired(beta)
        let after = lifecycle.label.split(separator: "|")
        XCTAssertEqual(after.count, 2, app.debugDescription)
        XCTAssertEqual(String(after[0]), instance, "The original scene must survive the round trip")
        XCTAssertGreaterThan(try XCTUnwrap(Int(after[1])), count,
                             "OS background retirement not verified (reported state \(previousState.rawValue), background observed: \(observedBackground))")
#else
        throw XCTSkip("Synthetic metadata UI fixture requires a Debug simulator")
#endif
    }
}
