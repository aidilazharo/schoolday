import AppIntents
import Foundation
import SwiftUI

enum SchooldayAssistantDestination: String {
    case quiz = "Quiz"
    case support = "Support"
    var category: String { self == .quiz ? "Learn" : "Me" }
}

struct SchooldayAssistantRequest: Equatable {
    let id = UUID()
    let destination: SchooldayAssistantDestination
    let accountScope: String
    let createdAt: TimeInterval

    func valid(for scope: String?, now: TimeInterval) -> Bool {
        scope == accountScope && !accountScope.isEmpty &&
        now.isFinite && createdAt.isFinite && now >= createdAt && now - createdAt < 30
    }
}

// A request is an ephemeral in-process navigation hint only, not an API command.
@MainActor final class SchooldayAssistantNavigation: ObservableObject {
    static let shared = SchooldayAssistantNavigation()
    @Published private(set) var request: SchooldayAssistantRequest?

    func offer(_ destination: SchooldayAssistantDestination, scope: String?) {
        guard let scope, !scope.isEmpty else { request = nil; return }
        request = SchooldayAssistantRequest(destination: destination, accountScope: scope,
                                          createdAt: ProcessInfo.processInfo.systemUptime)
    }
    func clear(_ expected: SchooldayAssistantRequest? = nil) {
        if expected == nil || request == expected { request = nil }
    }
}

struct OpenSchooldayQuiz: AppIntent {
    static var title: LocalizedStringResource = "Open Schoolday Quiz"
    static var description = IntentDescription("Open the signed-in Schoolday assessment screen.")
    static var openAppWhenRun = true
    static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

    func perform() async throws -> some IntentResult {
        await MainActor.run { offerSchooldayAssistant(.quiz) }
        return .result()
    }
}

struct OpenSchooldaySupport: AppIntent {
    static var title: LocalizedStringResource = "Open Schoolday Support"
    static var description = IntentDescription("Open Schoolday support without creating a request.")
    static var openAppWhenRun = true
    static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

    func perform() async throws -> some IntentResult {
        await MainActor.run { offerSchooldayAssistant(.support) }
        return .result()
    }
}

struct SchooldayAssistantShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: OpenSchooldayQuiz(),
                    phrases: ["Open quiz in \(.applicationName)", "Practice with \(.applicationName)"],
                    shortTitle: "Quiz", systemImageName: "book")
        AppShortcut(intent: OpenSchooldaySupport(),
                    phrases: ["Open support in \(.applicationName)"],
                    shortTitle: "Support", systemImageName: "questionmark.circle")
    }
}
