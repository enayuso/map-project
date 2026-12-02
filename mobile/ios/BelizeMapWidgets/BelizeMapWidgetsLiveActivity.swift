import ActivityKit
import SwiftUI
import WidgetKit

/// Renders the Live Activity started by LiveActivityModule.swift (main
/// app target) on the Lock Screen banner and the Dynamic Island — see
/// BelizeMap/NavigationActivityAttributes.swift for the shared data shape
/// this reads.
@available(iOS 16.2, *)
struct BelizeMapWidgetsLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: NavigationActivityAttributes.self) { context in
      LockScreenView(context: context)
    } dynamicIsland: { context in
      DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          Image(systemName: context.state.maneuverSymbol ?? "arrow.up").accessibilityHidden(true).font(.title2)
        }
        DynamicIslandExpandedRegion(.trailing) {
          Text("\(context.state.etaMinutes) min").font(.headline)
        }
        DynamicIslandExpandedRegion(.bottom) {
          VStack(alignment: .leading, spacing: 2) {
            Text(context.state.nextInstruction)
              .font(.subheadline)
              .lineLimit(2)
            if let arrival = context.state.arrivalLabel {
              Text(arrival).font(.caption)
            }
          }
          .padding(.horizontal, 8)
          .padding(.bottom, 4)
        }
      } compactLeading: {
        Image(systemName: context.state.maneuverSymbol ?? "arrow.up").accessibilityHidden(true)
      } compactTrailing: {
        Text("\(context.state.etaMinutes)m")
      } minimal: {
        Image(systemName: context.state.maneuverSymbol ?? "arrow.up").accessibilityHidden(true)
      }
    }
  }
}

@available(iOS 16.2, *)
private struct LockScreenView: View {
  let context: ActivityViewContext<NavigationActivityAttributes>

  var body: some View {
    HStack(spacing: 14) {
      Image(systemName: context.state.maneuverSymbol ?? "arrow.up").accessibilityHidden(true)
        .font(.system(size: 34))
      VStack(alignment: .leading, spacing: 4) {
        Text(context.state.nextInstruction)
          .font(.subheadline)
          .fontWeight(.semibold)
          .lineLimit(2)
        Text(
          String(
            format: "%.1f km · %d min left · %@",
            context.state.distanceToManeuverKm,
            context.state.etaMinutes,
            context.attributes.costingLabel
          )
        )
        .font(.caption)
        .foregroundStyle(.secondary)
        if let arrival = context.state.arrivalLabel {
          Text(arrival)
            .font(.caption)
            .fontWeight(.medium)
        }
      }
      Spacer()
    }
    .padding(16)
  }
}
