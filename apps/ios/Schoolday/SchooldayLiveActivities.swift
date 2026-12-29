import ActivityKit
import SwiftUI

@MainActor final class SchooldayLiveActivities: ObservableObject {
    static let shared = SchooldayLiveActivities()
    typealias Attributes = SchooldayActivityAttributes
    typealias Kind = Attributes.Kind
    typealias State = Attributes.ContentState
    @Published private(set) var focusDeadline: Date?
    private let focusOwner = UUID()
    private var focusExpiry: Task<Void, Never>?
    private var active: [Kind: Activity<Attributes>] = [:]
    private var updateRevision: [Kind: UUID] = [:]
    private var prepared = false

    var available: Bool {
        let plugin = Bundle.main.builtInPlugInsURL?.appendingPathComponent("SchooldayLiveActivityWidget.appex")
        return plugin.map { FileManager.default.fileExists(atPath: $0.path) } == true
            && ActivityAuthorizationInfo().areActivitiesEnabled
    }
    func prepare() {
        guard !prepared else { return }
        prepared = true
        // In-memory practice and upload state cannot be restored after termination.
        for activity in Activity<Attributes>.activities {
            if !active.values.contains(where: { $0.id == activity.id }) {
                Task { await activity.end(nil, dismissalPolicy: .immediate) }
            }
        }
    }
    func show(_ kind: Kind, owner: UUID, state: State) {
        guard available else { return }
        let stale = state.deadline ?? Date().addingTimeInterval(kind == .upload ? 120 : 300)
        let content = ActivityContent(state: state, staleDate: stale, relevanceScore: kind == .assessment ? 80 : kind == .focus ? 60 : 40)
        if let previous = active[kind] {
            if previous.attributes.owner == owner && (previous.activityState == .active || previous.activityState == .stale) {
                if previous.content.state != state || previous.activityState == .stale {
                    Task { await previous.update(content) }
                }
                return
            }
            finish(kind, owner: previous.attributes.owner)
        }
        do {
            active[kind] = try Activity.request(attributes: Attributes(kind: kind, owner: owner, started: Date()), content: content, pushType: nil)
        } catch { /* Optional: never block learning or uploads. */ }
    }
    // Update only the still-active matching upload. A late network callback
    // must not recreate a Live Activity after logout or upload retirement.
    func updateExisting(_ kind: Kind, owner: UUID, state: State) {
        guard let activity = active[kind], activity.attributes.owner == owner,
              activity.activityState == .active || activity.activityState == .stale else { return }
        if activity.content.state == state && activity.activityState != .stale { return }
        let content = ActivityContent(state: state, staleDate: Date().addingTimeInterval(120), relevanceScore: 40)
        let revision = UUID()
        updateRevision[kind] = revision
        Task {
            guard active[kind]?.id == activity.id, updateRevision[kind] == revision else { return }
            await activity.update(content)
        }
    }
    func finish(_ kind: Kind, owner: UUID) {
        guard let activity = active[kind], activity.attributes.owner == owner else { return }
        active[kind] = nil
        updateRevision[kind] = nil
        Task { await activity.end(nil, dismissalPolicy: .immediate) }
    }
    func startFocus(minutes: Int) {
        guard (5...120).contains(minutes), focusDeadline == nil else { return }
        let deadline = Date().addingTimeInterval(Double(minutes * 60))
        focusDeadline = deadline
        show(.focus, owner: focusOwner, state: State(deadline: deadline, status: "Studying"))
        focusExpiry?.cancel()
        focusExpiry = Task { [weak self] in
            do { try await Task.sleep(nanoseconds: UInt64(minutes) * 60_000_000_000) } catch { return }
            self?.reconcile()
        }
    }
    func stopFocus() {
        focusExpiry?.cancel(); focusExpiry = nil; focusDeadline = nil
        finish(.focus, owner: focusOwner)
    }
    func reconcile() {
        if let deadline = focusDeadline, deadline <= Date() { stopFocus() }
    }
    func endAll() {
        stopFocus()
        let snapshot = active
        for (kind, activity) in snapshot { finish(kind, owner: activity.attributes.owner) }
    }
}

struct StudyFocusSection: View {
    @ObservedObject private var activities = SchooldayLiveActivities.shared
    @State private var minutes = 25
    var body: some View {
        Section("Study focus") {
            if let deadline = activities.focusDeadline {
                Text(timerInterval: Date()...max(Date(), deadline), countsDown: true).font(.title2.monospacedDigit())
                Button("End focus session", role: .destructive) { activities.stopFocus() }
            } else {
                Picker("Duration", selection: $minutes) {
                    ForEach([5, 15, 25, 45, 60, 90, 120], id: \.self) { Text("\($0) minutes").tag($0) }
                }
                Button("Start focus session") { activities.startFocus(minutes: minutes) }
            }
            Text(activities.available ? "The timer can appear on the Lock Screen and Dynamic Island." : "Live Activities are unavailable; the timer works inside Schoolday.").font(.caption).foregroundStyle(.secondary)
        }
    }
}
