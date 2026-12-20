import ActivityKit
import SwiftUI
import WidgetKit

@main struct SchooldayLiveActivityWidget: Widget {
    typealias Attributes = SchooldayActivityAttributes
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: Attributes.self) { context in
            let presentation = publicPresentation(for: context)
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Image(systemName: context.attributes.kind.symbol).accessibilityHidden(true)
                    Text("Schoolday").font(.headline)
                    Spacer()
                    Text(context.attributes.kind.title).font(.caption)
                }
                HStack {
                    value(presentation, started: context.attributes.started).font(.title2.weight(.semibold)).monospacedDigit()
                    Spacer()
                    progressBar(presentation, width: 90)
                }
            }.padding().activityBackgroundTint(.black).activitySystemActionForegroundColor(.white)
                .foregroundStyle(.white).widgetURL(context.attributes.url)
        } dynamicIsland: { context in
            let presentation = publicPresentation(for: context)
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Label("Schoolday", systemImage: context.attributes.kind.symbol).font(.caption)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    value(presentation, started: context.attributes.started).font(.headline).monospacedDigit()
                }
                DynamicIslandExpandedRegion(.bottom) {
                    HStack {
                        Text(context.attributes.kind.title)
                        Spacer()
                        progressBar(presentation, width: 85)
                    }.font(.caption)
                }
            } compactLeading: {
                Image(systemName: context.attributes.kind.symbol).accessibilityLabel(context.attributes.kind.title)
            } compactTrailing: {
                value(presentation, started: context.attributes.started).font(.caption2.monospacedDigit()).frame(maxWidth: 72)
            } minimal: {
                Image(systemName: context.attributes.kind.symbol).accessibilityLabel(context.attributes.kind.title)
            }.widgetURL(context.attributes.url).keylineTint(.white)
        }
    }
    private func publicPresentation(for context: ActivityViewContext<Attributes>) -> Attributes.PublicPresentation {
        .init(state: context.state, isStale: context.isStale, now: Date())
    }

    @ViewBuilder private func progressBar(_ presentation: Attributes.PublicPresentation, width: CGFloat) -> some View {
        if case let .progress(completed, total) = presentation {
            ProgressView(value: Double(completed), total: Double(total))
                .frame(maxWidth: width)
                .accessibilityHidden(true)
        }
    }

    @ViewBuilder private func value(_ presentation: Attributes.PublicPresentation, started: Date) -> some View {
        switch presentation {
        case .ended:
            Text("Ended")
        case .openApp:
            Text("Open app")
        case let .countdown(deadline):
            Text(timerInterval: started...max(started, deadline), countsDown: true)
        case let .progress(completed, total):
            Text("\(completed)/\(total)").accessibilityLabel("Progress: \(completed) of \(total)")
        case let .status(status):
            Text(status)
        }
    }
}
