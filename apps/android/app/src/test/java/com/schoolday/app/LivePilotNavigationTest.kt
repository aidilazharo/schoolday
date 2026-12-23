package com.schoolday.app

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LivePilotNavigationTest {
    @Test fun allowsApprovedPilotRoutes() {
        for (id in listOf("Chats", "Institutions", "Profile", "Quiz", "Games", "Calls", "Friends", "Rankings", "Rewards", "Certificates", "Portfolio", "Career", "FamilyControls", "Security", "Support", "Courses", "Materials", "Assignments", "Grades", "Research")) assertTrue(id, LivePilotNavigation.allows(id))
    }
    @Test fun rejectsDeferredAndUnknownRoutes() {
        for (id in listOf("Gate", "Escrow", "GroupSettings", "StudyToPlay", "Offline", "Classroom", "Alerts", "Voting", "Unknown", "", "chats")) assertFalse(id, LivePilotNavigation.allows(id))
    }
}
