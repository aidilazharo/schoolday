# Schoolday system assistant navigation (SD-065)

The app exposes Quiz and Support as Android launcher shortcuts and an
OPEN_APP_FEATURE capability, and as two iOS App Intents/App Shortcuts.
These are navigation hints, never data disclosure, message sending, payments,
quiz answers, or support ticket creation. A vague or unsupported request opens
the normal app; use the existing menus if the OS does not expose a shortcut.

An incoming signal can only be scoped to an existing saved account. Existing
session validation and biometric app lock remain authoritative. The in-memory
request expires in 30 seconds of monotonic time, is consumed once, and is
discarded on sign-out, account replacement, or background/stop. Android accepts
only an explicit feature ID with no data URI; iOS requires system authentication
and returns no sensitive data. App lock and the startup quiz are not bypassed.

Android's declared inline inventory restricts the two destinations; launcher
shortcuts target the existing MainActivity. On iOS, the selected destination
still passes the release navigation allowlist.

Non-live CI: run `bash scripts/test-assistant-routes.sh` and
`python3 scripts/test-assistant-manifest.py`, plus native JUnit and XCTest,
Android debug/release CI and iOS simulator CI. Platform indexing, voice
recognition, store availability and physical-device acceptance are separate,
not asserted from these tests.

Official specifications: [Android open app feature](https://developer.android.com/reference/app-actions/built-in-intents/common/open-app-feature),
[shortcut schema](https://developer.android.com/develop/devices/assistant/action-schema),
[Apple intent authentication](https://developer.apple.com/documentation/appintents/appintent/authenticationpolicy).
