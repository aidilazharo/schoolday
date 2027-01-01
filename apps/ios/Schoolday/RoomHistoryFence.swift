import Foundation

/// Main-actor-owned generation for one room's outstanding history reads.
struct RoomHistoryFence {
    private var generation = UUID()
    mutating func begin() -> UUID {
        generation = UUID()
        return generation
    }
    mutating func invalidate() { _ = begin() }
    func accepts(_ read: UUID) -> Bool { generation == read }
}
