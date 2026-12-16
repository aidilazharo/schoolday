import ActivityKit
import SwiftUI
import WidgetKit

@main struct SchooldayLiveActivityWidget: Widget {
    typealias Attributes = SchooldayActivityAttributes
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: Attributes.self) { context in
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Image(systemName: context.attributes.kind.symbol)
                    Text("Schoolday").font(.headline)
                    Spacer()
                    Text(context.attributes.kind.title).font(.caption)
                }
                HStack {
                    value(context).font(.title2.weight(.semibold)).monospacedDigit()
                    Spacer()
                    if context.state.total > 0 {
                        ProgressView(value: Double(context.state.completed), total: Double(context.state.total)).frame(maxWidth: 90)
                    }
                }
            }.padding().activityBackgroundTint(.black).activitySystemActionForegroundColor(.white)
                .foregroundStyle(.white).widgetURL(context.attributes.url)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Label("Schoolday", systemImage: context.attributes.kind.symbol).font(.caption)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    value(context).font(.headline).monospacedDigit()
                }
                DynamicIslandExpandedRegion(.bottom) {
                    HStack {
                        Text(context.attributes.kind.title)
                        Spacer()
                        if context.state.total > 0 {
                            ProgressView(value: Double(context.state.completed), total: Double(context.state.total)).frame(maxWidth: 85)
                        }
                    }.font(.caption)
                }
            } compactLeading: {
                Image(systemName: context.attributes.kind.symbol).accessibilityLabel(context.attributes.kind.title)
            } compactTrailing: {
                value(context).font(.caption2.monospacedDigit()).frame(maxWidth: 72)
            } minimal: {
                Image(systemName: context.attributes.kind.symbol).accessibilityLabel(context.attributes.kind.title)
            }.widgetURL(context.attributes.url).keylineTint(.white)
        }
    }
    @ViewBuilder private func value(_ context: ActivityViewContext<Attributes>) -> some View {
        if context.isStale {
            Text(context.state.deadline.map { $0 <= Date() } == true ? "Ended" : "Open app")
        } else if let deadline = context.state.deadline {
            Text(timerInterval: context.attributes.started...max(context.attributes.started, deadline), countsDown: true)
        } else {
            Text(context.state.progressText.isEmpty ? "Active" : context.state.progressText)
        }
    }
}
