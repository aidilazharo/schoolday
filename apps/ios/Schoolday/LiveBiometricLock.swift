import Foundation
import CryptoKit
import LocalAuthentication

enum LiveBiometricLock {
    private static let scopeKey = "schoolday.biometric-lock.session.v1"
    private static let enrollmentKey = "schoolday.biometric-lock.enrollment.v1"

    static func scope(_ token: String) -> String {
        SHA256.hash(data: Data(("schoolday-biometric-lock-v1:" + token).utf8))
            .map { String(format: "%02x", $0) }.joined()
    }

    static func available() -> Bool {
        LAContext().canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil)
    }

    static func enabled(_ scope: String) -> Bool {
        UserDefaults.standard.string(forKey: scopeKey) == scope
    }

    // A fingerprint of Apple's opaque policy state, not a biometric template.
    static func enrollmentProof(_ context: LAContext) -> Data? {
        guard let data = context.evaluatedPolicyDomainState, !data.isEmpty else { return nil }
        return Data(SHA256.hash(data: data))
    }

    static func matchesEnrollment(_ proof: Data, scope: String) -> Bool {
        enabled(scope) && UserDefaults.standard.data(forKey: enrollmentKey) == proof
    }

    static func enable(_ scope: String, proof: Data) {
        UserDefaults.standard.set(proof, forKey: enrollmentKey)
        UserDefaults.standard.set(scope, forKey: scopeKey)
    }

    static func clear() {
        UserDefaults.standard.removeObject(forKey: scopeKey)
        UserDefaults.standard.removeObject(forKey: enrollmentKey)
    }
}
