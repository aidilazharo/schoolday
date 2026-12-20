import SwiftUI
import Foundation

struct StudyRound {
    let questions: [StudyQuestion]
    let required: Int
    private(set) var correct = 0
    var complete: Bool { correct >= required }
    var current: StudyQuestion? { questions.indices.contains(correct) ? questions[correct] : nil }
    mutating func submit(_ value: Int) -> Bool {
        guard !complete, let q = current, value == q.answer else { return false }
        correct += 1
        return true
    }
}
struct StudyToPlayView: View {
    @State private var band = 1
    @State private var required = 3
    @State private var minutes = 30
    @State private var round: StudyRound?
    @State private var options: [Int] = []
    @State private var feedback = ""
    @State private var until: TimeInterval?
    private var now: TimeInterval { ProcessInfo.processInfo.systemUptime }
    var body: some View {
        DisclosureGroup("Study to Play · preview") {
            Text("Free offline practice. This preview does not lock your phone or change Screen Time settings.").font(.caption)
            if let until {
                TimelineView(.periodic(from: .now, by: 1)) { _ in
                    let remaining = max(0, Int(ceil(until - now)))
                    Text(remaining > 0 ? "Practice access: \(remaining / 60)m \(remaining % 60)s" : "Practice access expired").font(.headline)
                }
                Button("End practice / reset") { reset() }
            } else if let active = round, let q = active.current {
                Text("Correct answers: \(active.correct)/\(active.required)").font(.caption)
                ProgressView(value: Double(active.correct), total: Double(active.required))
                    .accessibilityLabel("Correct answers")
                    .accessibilityValue("\(active.correct) of \(active.required)")
                Text(q.prompt).font(.title2).accessibilityAddTraits(.isHeader)
                ForEach(options, id: \.self) { value in
                    Button(String(value)) { submit(value) }.buttonStyle(.bordered)
                }
                if !feedback.isEmpty { Text(feedback).font(.caption) }
                Button("Exit practice") { reset() }
            } else {
                Picker("Age band", selection: $band) { ForEach(StudyBank.bands.indices,id:\.self) { i in Text(StudyBank.bands[i].label).tag(i) } }
                Picker("Correct answers", selection: $required) { ForEach(StudyBank.required,id:\.self) { Text(String($0)).tag($0) } }
                Picker("Access duration", selection: $minutes) { ForEach(StudyBank.minutes,id:\.self) { Text("\($0) minutes").tag($0) } }
                Button("Start offline quiz") {
                    round = StudyRound(questions: Array(StudyBank.bands[band].questions.shuffled().prefix(required)), required: required)
                    makeOptions()
                }
            }
            Text("Emergency calls, messaging and essential functions stay accessible. No points charged.").font(.caption)
        }
    }
    private func makeOptions() {
        guard let q = round?.current else { return }
        options = [q.answer, q.answer + 1, q.answer + 2, q.answer + 3].shuffled()
    }
    private func submit(_ value: Int) {
        guard var active = round, until == nil else { return }
        if active.submit(value) {
            round = active
            feedback = ""
            if active.complete { until = now + Double(minutes * 60) } else { makeOptions() }
        } else { feedback = "Try again. Take your time." }
    }
    private func reset() { round = nil; until = nil; feedback = ""; options = [] }
}
