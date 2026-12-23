package com.schoolday.app

/** Release submenu routes only. Authentication and permission checks remain in each screen. */
internal object LivePilotNavigation {
    private val destinations = setOf("Chats", "Institutions", "Profile", "Quiz", "Games", "Calls", "Friends", "Rankings", "Rewards", "Certificates", "Portfolio", "Career", "FamilyControls", "Security", "Support", "Courses", "Materials", "Assignments", "Grades", "Research")
    fun allows(destination: String): Boolean = destination in destinations
}
