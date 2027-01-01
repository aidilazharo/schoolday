import Foundation

struct MenuNotificationCounts: Decodable {
    let accountId: String
    let counts: [String: Int]
    func badge(for menu: String, account: String) -> String? {
        guard accountId == account, ["Chats", "Games", "Calls", "Friends"].contains(menu),
              let count = counts[menu], count > 0 else { return nil }
        return count > 99 ? "99+" : String(count)
    }
}
