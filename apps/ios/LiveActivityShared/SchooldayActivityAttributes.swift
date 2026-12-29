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
        let completed: Int
        let total: Int
        let deadline: Date?
        let status: String

        // Activity state can be rendered while the app is locked. Only known
        // generic copy is allowed even when restoring previously decoded state.
        private static let publicStatuses: Set<String> = [
            "", "Studying", "Practising", "Question ready", "Uploading", "Confirming upload", "Validating", "Sending"
        ]
        private enum CodingKeys: String, CodingKey { case completed, total, deadline, status }
        init(completed: Int = 0, total: Int = 0, deadline: Date? = nil, status: String = "") {
            self.total = max(0, total)
            self.completed = min(max(0, completed), self.total)
            self.deadline = deadline
            self.status = Self.publicStatuses.contains(status) ? status : ""
        }
        init(from decoder: Decoder) throws {
            let fields = try decoder.container(keyedBy: CodingKeys.self)
            self.init(
                completed: try fields.decode(Int.self, forKey: .completed),
                total: try fields.decode(Int.self, forKey: .total),
                deadline: try fields.decodeIfPresent(Date.self, forKey: .deadline),
                status: try fields.decode(String.self, forKey: .status)
            )
        }
        var progressText: String { total > 0 ? "\(completed)/\(total)" : status }
    }
    enum PublicPresentation: Equatable {
        case ended
        case openApp
        case countdown(Date)
        case progress(completed: Int, total: Int)
        case status(String)

        init(state: ContentState, isStale: Bool, now: Date) {
            if let deadline = state.deadline, deadline <= now {
                self = .ended
            } else if isStale {
                self = .openApp
            } else if let deadline = state.deadline {
                self = .countdown(deadline)
            } else if state.total > 0 {
                self = .progress(completed: state.completed, total: state.total)
            } else {
                self = .status(state.status.isEmpty ? "Active" : state.status)
            }
        }
    }

    let kind: Kind
    let owner: UUID
    let started: Date
    var url: URL? { URL(string: "schoolday://activity/"+kind.rawValue) }
}
