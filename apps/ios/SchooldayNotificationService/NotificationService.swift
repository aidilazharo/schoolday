import Foundation
import Intents
import UserNotifications

final class NotificationService: UNNotificationServiceExtension {
    private let gate = NotificationCompletionGate()

    override func didReceive(_ request: UNNotificationRequest, withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void) {
        let original = request.content
        let content = NotificationBrandingPolicy.safeContent(original)
        let id = gate.begin(fallback: content, handler: contentHandler)
        guard let brand = NotificationBrandingPolicy.brand(for: original),
              let encoded = InstitutionLogoData.encoded[brand.logoKey],
              let data = Data(base64Encoded: encoded), !data.isEmpty else {
            gate.finish(id: id, content: content); return
        }
        // The opted-in institution/group identity, not a private sender's identity.
        let avatar = INImage(imageData: data)
        let group = brand.conversation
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
            guard error == nil else { self.gate.finish(id: id, content: content); return }
            let updated = try? content.updating(from: intent)
            // The communication API must not replace the generic alert text.
            let result = updated.flatMap { $0.body == content.body && $0.title == content.title && $0.subtitle.isEmpty ? $0 : nil }
            self.gate.finish(id: id, content: result ?? content)
        }
    }

    override func serviceExtensionTimeWillExpire() { gate.finish() }
}
