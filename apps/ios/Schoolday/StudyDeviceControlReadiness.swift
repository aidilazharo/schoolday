import FamilyControls
import ManagedSettings
import DeviceActivity

// Capability probe only. Never authorize or shield until verified guardian
// enrollment, signed extensions, and offline recovery are implemented.
enum StudyDeviceControlReadiness {
    @MainActor static var familyAuthorizationApproved: Bool {
        AuthorizationCenter.shared.authorizationStatus == .approved
    }
    static let enforcementEnabled = false
}
