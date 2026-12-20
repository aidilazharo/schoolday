import Foundation

// Single-use, foreground-only prompt results tied to the original session.
struct BiometricAccessState {
    struct Attempt: Equatable { let session: String; let id: UUID }
    private var active = true
    private var pending: Attempt?
    private var unlocked: String?

    func locked(_ session: String, enabled: Bool) -> Bool {
        enabled && (!active || unlocked != session)
    }
    mutating func begin(_ session: String) -> Attempt? {
        guard active, pending == nil else { return nil }
        let attempt = Attempt(session: session, id: UUID())
        pending = attempt
        return attempt
    }
    mutating func finish(_ attempt: Attempt, current: String?, verified: Bool) -> Bool {
        guard pending == attempt else { return false }
        pending = nil
        guard active, verified, attempt.session == current else { return false }
        unlocked = current
        return true
    }
    mutating func enterForeground() { active = true }
    mutating func enterBackground() { active = false; invalidate() }
    mutating func invalidate() { pending = nil; unlocked = nil }
}
