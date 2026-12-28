import SwiftUI
import UIKit

enum SchooldayNavigationStyle: Equatable {
    case solid, glass, material

    static func resolve(supportsGlass: Bool, reduceTransparency: Bool) -> Self {
        if reduceTransparency { return .solid }
        return supportsGlass ? .glass : .material
    }
}

/// Liquid Glass belongs to navigation, not chat bubbles, lists or quiz content.
/// Keep the existing iOS 17 deployment target and honor Reduce Transparency.
struct SchooldayNavigationChrome: ViewModifier {
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency

    private var style: SchooldayNavigationStyle {
        if #available(iOS 26.0, *) {
            return .resolve(supportsGlass: true, reduceTransparency: reduceTransparency)
        }
        return .resolve(supportsGlass: false, reduceTransparency: reduceTransparency)
    }

    @ViewBuilder func body(content: Content) -> some View {
        if style == .solid {
            content
                .background(Color(uiColor: .secondarySystemBackground), in: Capsule())
                .overlay { Capsule().strokeBorder(Color(uiColor: .separator), lineWidth: 1) }
        } else if #available(iOS 26.0, *), style == .glass {
            content.glassEffect(.regular, in: Capsule())
        } else {
            content
                .background(.regularMaterial, in: Capsule())
                .overlay { Capsule().strokeBorder(Color(uiColor: .separator), lineWidth: 1) }
        }
    }
}
