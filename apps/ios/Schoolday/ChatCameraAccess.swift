import AVFoundation

enum ChatCameraAccess: Equatable {
    case present, ask, settings, restricted, unavailable

    init(available: Bool, authorization: AVAuthorizationStatus) {
        guard available else { self = .unavailable; return }
        switch authorization {
        case .authorized: self = .present
        case .notDetermined: self = .ask
        case .denied: self = .settings
        case .restricted: self = .restricted
        @unknown default: self = .unavailable
        }
    }

    var permissionLabel: String {
        switch self {
        case .present: return "Camera: Allowed. Opens only when you choose Camera or scan a QR code."
        case .ask: return "Camera: Not decided. Asked only when you explicitly use the camera."
        case .settings: return "Camera: Blocked. Open iOS Settings for Schoolday or choose Photos instead."
        case .restricted: return "Camera: Restricted on this device. Choose Photos instead."
        case .unavailable: return "Camera: Unavailable. Choose Photos instead."
        }
    }
}
