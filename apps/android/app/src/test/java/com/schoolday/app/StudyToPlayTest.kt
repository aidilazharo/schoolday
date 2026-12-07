package com.schoolday.app
import org.junit.Test
import org.junit.Assert.*

class StudyToPlayTest {
    @Test fun wrongAnswerDoesNotAdvanceAndCompletionCannotBeReplayed(){
        val questions=StudyBank.bands[1].questions.take(3)
        val round=StudyRound(questions,3)
        assertFalse(round.submit(-1))
        assertEquals(0,round.correct)
        questions.forEach{assertTrue(round.submit(it.answer))}
        assertTrue(round.complete)
        assertFalse(round.submit(questions.last().answer))
        assertEquals(3,round.correct)
        assertFalse(StudyDeviceControlReadiness.enforcementEnabled)
    }
    @Test fun bankSupportsTenQuestions(){
        StudyBank.bands.forEach{b->assertTrue(b.questions.size>=10);assertEquals(b.questions.size,b.questions.map{it.id}.toSet().size)}
    }
}
