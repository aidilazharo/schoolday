# Schoolday development instructions

## Cross-platform updates

For every Schoolday UI, feature, bug fix, or code update, review and implement the corresponding change across all three supported clients: web (React/TypeScript), Android (Kotlin/Jetpack Compose), and iOS (Swift/SwiftUI). Keep behavior, navigation, styling, and user-facing functionality consistent while adapting to native platform conventions and screen sizes.

For shared backend or database changes, verify compatibility with all three clients. If a change is inherently platform-specific, verify the equivalent experience on the other clients and document why no corresponding code change is needed.

Check relevant builds and tests for all affected platforms. Report any outstanding platform-specific implementation or verification. Do not mark a cross-platform update complete while a required platform change remains outstanding.
