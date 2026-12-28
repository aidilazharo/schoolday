# Schoolday native design system

The Android app uses Compose Material 3 for controls, navigation, typography,
surfaces and layout. Android 12+ uses system-generated Material You colors
in light and dark appearances, with contrasting neutral Schoolday fallbacks
on older supported Android versions. The Schoolday black-and-white icon and
wordmark remain unchanged. Use paired semantic roles rather than applying
fixed light backgrounds or dark text to arbitrary system colors.

The iOS and iPadOS app uses Apple's Human Interface Guidelines, SwiftUI
system controls and semantic colors. Its shared navigation chrome uses
Liquid Glass on iOS 26 and later. iOS 17–25 retain regular system material;
Reduce Transparency uses a solid system background and Reduce Motion
disables the custom submenu transition. Glass is for navigational controls,
not chat, forms or quiz content.

This is a shared theme and navigation migration; it does not change the
authentication, capability, account, payment, child safety, offline or
message-delivery rules. Existing feature navigation and labels are unchanged.
Native tests check fallback text contrast and navigation style selection.
The full native build, offline automated navigation regression, large-text,
light/dark and reduced-transparency visual audit are required before
claiming the wider presentation migration complete. No store submission,
real account or production API call is needed for design validation.

References:
- https://developer.android.com/develop/ui/compose/designsystems/material3
- https://developer.apple.com/design/human-interface-guidelines/materials
- https://developer.apple.com/documentation/SwiftUI/Applying-Liquid-Glass-to-custom-views
