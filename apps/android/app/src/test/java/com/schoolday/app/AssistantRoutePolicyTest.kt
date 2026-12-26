package com.schoolday.app

import org.junit.Assert.*
import org.junit.Test

class AssistantRoutePolicyTest {
    @Test fun knownFeatureAndAccountBoundExpiry() {
        val quiz = AssistantRoutePolicy.parse(AssistantRoutePolicy.ACTION, "schoolday_quiz", false, "a", 1000)!!
        assertEquals("Quiz", quiz.destination)
        assertEquals("Learn", quiz.category)
        assertTrue(quiz.validFor("a", 30999))
        assertFalse(quiz.validFor("a", 31000))
        assertFalse(quiz.validFor("a", 999))
        assertFalse(quiz.validFor("b", 1500))
        assertFalse(quiz.validFor(null, 1500))
        val support = AssistantRoutePolicy.parse(AssistantRoutePolicy.ACTION, "schoolday_support", false, "a", 1000)!!
        assertEquals("Support", support.destination)
        assertEquals("Me", support.category)
    }
    @Test fun rejectsUntrustedOrUnboundDestinations() {
        for (feature in listOf(null, "", "quiz", "schoolday_quiz ", "Chats", "upload", "https://schoolday.my")) {
            assertNull(AssistantRoutePolicy.parse(AssistantRoutePolicy.ACTION, feature, false, "a", 1000))
        }
        assertNull(AssistantRoutePolicy.parse("android.intent.action.VIEW", "schoolday_quiz", false, "a", 1000))
        assertNull(AssistantRoutePolicy.parse(AssistantRoutePolicy.ACTION, "schoolday_quiz", true, "a", 1000))
        assertNull(AssistantRoutePolicy.parse(AssistantRoutePolicy.ACTION, "schoolday_quiz", false, null, 1000))
        assertNull(AssistantRoutePolicy.parse(AssistantRoutePolicy.ACTION, "schoolday_quiz", false, "", 1000))
        assertNull(AssistantRoutePolicy.parse(AssistantRoutePolicy.ACTION, "schoolday_quiz", false, "a", -1))
    }
}
