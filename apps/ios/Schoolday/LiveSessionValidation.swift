// Decide whether a response to a session check may still affect the UI.
enum LiveSessionValidation {
    enum Mode: Equatable { case active, restoring }
    enum FailureDecision: Equatable { case ignore, retry, retire }

    static func canApply(mode: Mode, expectedToken: String, currentToken: String?,
                         restoring: Bool, storedToken: String? = nil, cancelled: Bool) -> Bool {
        guard !cancelled else { return false }
        if let currentToken { return currentToken == expectedToken }
        return mode == .restoring && restoring && storedToken == expectedToken
    }

    static func failure(mode: Mode, expectedToken: String, currentToken: String?,
                        restoring: Bool, storedToken: String? = nil, cancelled: Bool, status: Int?,
                        expiresAt: Int64?, now: Int64) -> FailureDecision {
        guard canApply(mode: mode, expectedToken: expectedToken, currentToken: currentToken,
                       restoring: restoring, storedToken: storedToken, cancelled: cancelled) else { return .ignore }
        if status == 401 || status == 403 { return .retire }
        if let expiresAt, expiresAt <= now { return .retire }
        return .retry
    }
}
