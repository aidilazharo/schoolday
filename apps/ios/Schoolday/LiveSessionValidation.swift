import Foundation

// Decide whether a response to a session check may still affect the UI.
enum LiveSessionValidation {
    static func retryDelay(failures: Int, random: Double = Double.random(in: 0...1)) -> UInt64 {
        guard failures > 0 else { return 60_000_000_000 }
        let jitter = min(1, max(0, random))
        // Preserve jitter even at the upper retry tier.
        let base = min(24_000, 2_000 * pow(2, Double(min(failures - 1, 4))))
        return UInt64((base * (1 + 0.25 * jitter)).rounded()) * 1_000_000
    }

    static func matchesResponse(expectedToken: String, expectedAccount: String?, token: String,
                                account: String, expiresAt: Int64?, now: Int64) -> Bool {
        guard let expiresAt else { return false }
        return token == expectedToken && !account.isEmpty && (expectedAccount == nil || expectedAccount == account) && expiresAt > now
    }

    enum StoredRead: Equatable { case saved(String), missing, unavailable }

    static func storedRead(notFound: Bool, success: Bool, token: String?) -> StoredRead {
        if notFound { return .missing }
        guard success, let token, token.utf8.count == 64,
              token.utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) }) else { return .unavailable }
        return .saved(token)
    }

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
        if status == 401 { return .retire }
        if let expiresAt, expiresAt <= now { return .retire }
        return .retry
    }
}
