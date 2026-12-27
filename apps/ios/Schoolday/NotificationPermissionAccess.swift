import UserNotifications

enum NotificationPermissionAccess: Equatable {
    case checking, canAsk, allowed, quiet, settingsRequired, unavailable

    init(_ status: UNAuthorizationStatus) {
        switch status {
        case .notDetermined: self = .canAsk
        case .denied: self = .settingsRequired
        case .authorized: self = .allowed
        case .provisional: self = .quiet
        case .ephemeral: self = .unavailable
        @unknown default: self = .unavailable
        }
    }

    static func mayPresent(sessionKey: String?, disabledKey: String?) -> Bool {
        guard let sessionKey, !sessionKey.isEmpty else { return false }
        return sessionKey != disabledKey
    }

    var canRegister: Bool { self == .allowed || self == .quiet }

    var label: String {
        switch self {
        case .checking: return "Checking notification permission…"
        case .canAsk: return "Notifications aren’t enabled on this device."
        case .allowed: return "Device notifications allowed."
        case .quiet: return "Quiet notifications allowed."
        case .settingsRequired: return "Notifications are off. To enable them, open iOS Settings."
        case .unavailable: return "Notification permission is unavailable."
        }
    }
}
