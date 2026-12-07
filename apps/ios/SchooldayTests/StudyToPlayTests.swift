import XCTest
@testable import Schoolday

final class StudyToPlayTests: XCTestCase {
    func testWrongAnswerDoesNotAdvanceAndCompletionCannotBeReplayed() {
        let questions = Array(StudyBank.bands[1].questions.prefix(3))
        var round = StudyRound(questions: questions, required: 3)
        XCTAssertFalse(round.submit(-1))
        XCTAssertEqual(round.correct, 0)
        for q in questions { XCTAssertTrue(round.submit(q.answer)) }
        XCTAssertTrue(round.complete)
        XCTAssertFalse(round.submit(questions[2].answer))
        XCTAssertEqual(round.correct, 3)
        XCTAssertFalse(StudyDeviceControlReadiness.enforcementEnabled)
    }
    func testBank() {
        for band in StudyBank.bands {
            XCTAssertGreaterThanOrEqual(band.questions.count, 10)
            XCTAssertEqual(Set(band.questions.map(\.id)).count, band.questions.count)
        }
    }
}
