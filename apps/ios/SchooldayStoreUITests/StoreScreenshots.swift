import XCTest

final class StoreScreenshots: XCTestCase {
    func testSignedOutScreens() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en-GB)", "-AppleLocale", "en_GB",
                               "-schoolday.auth.language", "en"]
        XCUIDevice.shared.orientation = UIDevice.current.userInterfaceIdiom == .pad ? .landscapeLeft : .portrait
        app.launch()
        XCTAssertTrue(app.staticTexts["Schoolday"].waitForExistence(timeout: 30))
        XCTAssertTrue(app.textFields["Email"].waitForExistence(timeout: 15))
        XCTAssertEqual(app.state, .runningForeground)
        capture("01-welcome")
        let register = app.buttons["Register"].firstMatch
        XCTAssertTrue(register.waitForExistence(timeout: 10))
        register.tap()
        XCTAssertTrue(app.textFields["Full name"].waitForExistence(timeout: 10))
        XCTAssertEqual(app.state, .runningForeground)
        capture("02-registration")
    }

    private func capture(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = "schoolday-store-" + name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
