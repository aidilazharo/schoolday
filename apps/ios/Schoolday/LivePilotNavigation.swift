// Release submenu routes only. Authentication and permission checks remain in each screen.
enum LivePilotNavigation {
    private static let destinations: Set<String> = ["Chats", "Institutions", "Profile", "Quiz", "Games", "Calls", "Friends", "Rankings", "Rewards", "Certificates", "Portfolio", "Career", "FamilyControls", "Security", "Support", "Courses", "Materials", "Assignments", "Grades", "Research"]
    static func allows(_ destination: String) -> Bool { destinations.contains(destination) }
}
