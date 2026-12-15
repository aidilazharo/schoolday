import Foundation
import Intents
import UserNotifications

final class NotificationService: UNNotificationServiceExtension {
    private let lock = NSLock()
    private var completion: ((UNNotificationContent) -> Void)?
    private var fallback: UNNotificationContent?
    private func finish(_ content: UNNotificationContent?) {
        lock.lock()
        let handler = completion
        let value = content ?? fallback
        completion = nil
        fallback = nil
        lock.unlock()
        if let handler, let value { handler(value) }
    }
    override func didReceive(_ request: UNNotificationRequest, withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void) {
        lock.lock()
        completion = contentHandler
        fallback = request.content
        lock.unlock()
        let content = request.content
        guard let key = content.userInfo["logoKey"] as? String,
              key != "schoolday",
              let encoded = InstitutionLogoData.encoded[key],
              let data = Data(base64Encoded: encoded),
              let group = content.userInfo["conversationId"] as? String,
              !group.isEmpty, group.count <= 100, !content.title.isEmpty else {
            finish(content); return
        }
        // The opted-in institution/group identity, not a private sender's identity.
        let avatar = INImage(imageData: data)
        let sender = INPerson(personHandle: INPersonHandle(value: group, type: .unknown),
                              nameComponents: nil, displayName: content.title,
                              image: avatar, contactIdentifier: nil, customIdentifier: group)
        let intent = INSendMessageIntent(recipients: nil, outgoingMessageType: .outgoingMessageText,
                                         content: content.body, speakableGroupName: INSpeakableString(spokenPhrase: content.title),
                                         conversationIdentifier: group, serviceName: "Schoolday", sender: sender, attachments: nil)
        intent.setImage(avatar, forParameterNamed: \.speakableGroupName)
        let interaction = INInteraction(intent: intent, response: nil)
        interaction.direction = .incoming
        interaction.donate { [weak self] error in
            guard let self else { return }
            guard error == nil else { self.finish(content); return }
            self.finish((try? content.updating(from: intent)) ?? content)
        }
    }
    override func serviceExtensionTimeWillExpire() { finish(nil) }
}
