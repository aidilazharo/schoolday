import ActivityKit
import Foundation

// No user names, messages, identifiers, answers or school names on shared surfaces.
struct SchooldayActivityAttributes: ActivityAttributes {
    enum Kind: String, Codable, Hashable {
        case focus, assessment, quiz, upload
        var title: String {
            switch self {
            case .focus: return "Study focus"
            case .assessment: return "Assessment practice"
            case .quiz: return "Quick quiz"
            case .upload: return "Media upload"
            }
        }
        var symbol: String {
            switch self {
            case .focus: return "book"
            case .assessment: return "list.bullet.clipboard"
            case .quiz: return "questionmark.circle"
            case .upload: return "arrow.up.circle"
            }
        }
    }
    struct ContentState: Codable, Hashable {
        var completed: Int
        var total: Int
        var deadline: Date?
        var status: String
        init(completed: Int = 0, total: Int = 0, deadline: Date? = nil, status: String = "") {
            self.total = max(0, total)
            self.completed = min(max(0, completed), self.total)
            self.deadline = deadline
            self.status = status
        }
        var progressText: String { total > 0 ? "\(completed)/\(total)" : status }
    }
    let kind: Kind
    let owner: UUID
    let started: Date
    var url: URL? { URL(string: "schoolday://activity/"+kind.rawValue) }
}
