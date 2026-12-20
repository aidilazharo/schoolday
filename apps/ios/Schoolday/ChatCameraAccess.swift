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
}
