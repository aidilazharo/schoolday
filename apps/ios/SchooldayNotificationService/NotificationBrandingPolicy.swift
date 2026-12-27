import Foundation
import UserNotifications

/// Only the server's generic activity envelope may become a communication
/// notification. Old or unavailable artwork leaves the original safe title.
enum NotificationBrandingPolicy {
    static let genericTitle = "Schoolday"
    static let genericBody = "You have a new notification."
    private static let logoKeys: Set<String> = ["sk", "smk", "um"]

    static func validTitle(_ title: String) -> Bool {
        !title.isEmpty && title.utf16.count <= 120 &&
        title == title.trimmingCharacters(in: .whitespacesAndNewlines) &&
        !title.unicodeScalars.contains {
            switch $0.properties.generalCategory {
            case .control, .format, .surrogate, .lineSeparator, .paragraphSeparator: return true
            default: return false
            }
        }
    }

    static func safeContent(_ content: UNNotificationContent) -> UNNotificationContent {
        let copy = (content.mutableCopy() as? UNMutableNotificationContent) ?? UNMutableNotificationContent()
        // Even if an unexpected mutable push includes private text or
        // attachments, do not enrich or present those extras.
        copy.title = content.body == genericBody && validTitle(content.title) ? content.title : genericTitle
        if let approved = brand(for: content) {
            // Never carry arbitrary custom metadata into the enriched activity.
            copy.userInfo = ["logoKey": approved.logoKey, "conversationId": approved.conversation]
        } else {
            copy.threadIdentifier = ""
            copy.userInfo = [:]
        }
        copy.body = genericBody
        copy.subtitle = ""
        copy.attachments = []
        return copy
    }

    struct Brand: Equatable {
        let logoKey: String
        let conversation: String
    }

    static func brand(for content: UNNotificationContent) -> Brand? {
        guard content.body == genericBody, validTitle(content.title),
              content.title != genericTitle,
              content.subtitle.isEmpty, content.attachments.isEmpty,
              let key = content.userInfo["logoKey"] as? String, logoKeys.contains(key),
              let group = content.userInfo["conversationId"] as? String,
              (1...100).contains(group.utf8.count),
              group.utf8.allSatisfy({ (65...90).contains($0) || (97...122).contains($0) ||
                  (48...57).contains($0) || $0 == 45 || $0 == 95 }),
              content.threadIdentifier == group else { return nil }
        return Brand(logoKey: key, conversation: group)
    }
}

/// A completion callback can run after timeout or after another request has
/// started. It must never deliver the wrong request's content to a new handler.
final class NotificationCompletionGate {
    private let lock = NSLock()
    private var pending: (id: UUID, fallback: UNNotificationContent, handler: (UNNotificationContent) -> Void)?

    func begin(fallback: UNNotificationContent, handler: @escaping (UNNotificationContent) -> Void) -> UUID {
        let id = UUID()
        lock.lock()
        let previous = pending
        pending = (id, fallback, handler)
        lock.unlock()
        if let previous { previous.handler(previous.fallback) }
        return id
    }

    func finish(id: UUID? = nil, content: UNNotificationContent? = nil) {
        lock.lock()
        guard let request = pending, id == nil || request.id == id else {
            lock.unlock(); return
        }
        pending = nil
        lock.unlock()
        request.handler(content ?? request.fallback)
    }
}
