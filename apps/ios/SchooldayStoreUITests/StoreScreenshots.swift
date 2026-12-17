import XCTest

final class StoreScreenshots: XCTestCase {
    func testSignedOutScreens() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en-GB)", "-AppleLocale", "en_GB",
                               "-schoolday.auth.language", "en"]
        XCUIDevice.shared.orientation = UIDevice.current.userInterfaceIdiom == .pad ? .landscapeLeft : .portrait
        app.launch()
        // The startup quiz is modal, even when sign-in elements are visible in the tree.
        let skipQuiz = app.buttons["Skip"].firstMatch
        XCTAssertTrue(skipQuiz.waitForExistence(timeout: 30), "Expected the startup quiz")
        skipQuiz.tap()
        XCTAssertTrue(app.staticTexts["Schoolday"].waitForExistence(timeout: 30))
        XCTAssertTrue(app.textFields["Email"].waitForExistence(timeout: 15))
        XCTAssertEqual(app.state, .runningForeground)
        capture("01-welcome")
        let register = app.buttons["Register"].firstMatch
        let registerHittable = XCTNSPredicateExpectation(predicate: NSPredicate(format: "hittable == true"), object: register)
        XCTAssertEqual(XCTWaiter.wait(for: [registerHittable], timeout: 15), .completed, "Registration must be tappable after closing the quiz")
        register.tap()
        XCTAssertTrue(app.textFields["Full name"].waitForExistence(timeout: 15), "Expected the registration form")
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
