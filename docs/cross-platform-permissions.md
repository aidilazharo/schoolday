# Schoolday device permissions

Notification permission is now requested independently of APNs, FCM and Web Push provider configuration. In Notifications & permissions, first allow OS/browser notifications, then register push when the service is ready. Denying access does not prevent login or chat. Android and iOS provide links to system settings. Web users manage permission in site settings. Existing generic lock-screen notification content is unchanged.

On web, the Notifications & permissions screen requests authorization only when the browser status is undecided and the user presses **Allow notifications**. A denial requires browser site settings. Settings now refreshes the accessible status when the browser reports a notification-permission change, with focus and visibility as fallbacks. None of these refreshes prompts again or registers push. **Register / refresh push** requires a granted browser permission and a configured provider and checks permission before publishing a subscription. A provider failure never blocks the separate browser permission control. Run `node scripts/check-notification-permission.mjs` in `apps/app` for synthetic checks (no real permission, worker, subscription, provider, or login). See the [WHATWG Notifications standard](https://notifications.spec.whatwg.org/).

This web Settings change does not alter notification onboarding, existing server subscriptions, native prompt/Settings routes, or push delivery. Aligning native manual registration with the separate authorization control, lifecycle status refresh, and validating physical devices remain SD-053 follow-ups.

Private conversation pairing QR input is opt-in. iOS uses VisionKit's live QR scanner and requests camera access; Android delegates to the system camera or scoped image picker and decodes locally with ZXing; compatible web browsers use BarcodeDetector and a camera stream, stopped on successful scan, cancellation, timeout or unmount. Unsupported devices can paste the code. Only UUID plus 64 hexadecimal characters are accepted; users still explicitly join the conversation. QR contents contain the private conversation key: share only through a trusted channel. No camera frames or QR contents are uploaded by the scanners. This is not one-time account/device linking.

On web, switching away from a visible scan, leaving the page, or disabling the
scanner now stops every acquired camera track and ignores late scans or camera
requests. Returning does not restart the camera. Users can explicitly retry
or paste a code. If the browser has not completed a camera request after
30 seconds, the scanner stops waiting and discards any late camera stream.
The browser controls whether its permission prompt stays open. Run `node scripts/check-pairing-camera-lifecycle.mjs` from
`apps/app` for a synthetic browser test; it does not access a real camera or
perform a join.

Nearby Wi-Fi still requires accepted private conversations with both devices active. Bluetooth, audio/video calling, media transfer, location/contact sharing and biometric app lock are not completed by this change. Do not declare unused sensitive permissions.

For an internal source or extracted APK manifest review, run
`python3 scripts/test-native-pilot-scope.py --android-manifest /path/to/manifest.xml --android-scoped-media`.
The optional check flags broad gallery/storage declarations and legacy storage mode.
It does not request permissions, run a device, or change publishing rules.

## Acceptance checklist (not yet executed)
- iOS: clean install; allow/deny camera and notifications, verify Settings entries, scan valid/invalid QR, cancel and reopen, verify no camera remains active.
- Android: Android 13+ allow/deny notification; provider unavailable still permits OS authorization; camera/image picker scan and cancellation; older Android notification settings; no broad photo/storage permission.
- Web: HTTPS supported browser scan, denied camera, 60-second timeout, navigation/unmount, unsupported browser paste fallback, notification permission independent of provider readiness.
- All: registration remains opt-in; verify actual push delivery only with configured production providers and signed builds; verify private QR never joins automatically; no sensitive lock-screen content.

## SD-082 contextual permission and account-switch safety

The device-permission dashboard describes actual supported paths rather than
claiming that all media is unavailable. Web reports camera/microphone
permission without requesting them from Settings. Android delegates camera
and selected file access to system intents and does not request broad media
storage access; the dashboard reports whether camera hardware is present.
iOS reads its camera authorization and camera availability on foreground
return, without prompting. Photos, video and documents use scoped pickers.
Native microphone capture, Bluetooth and automatic location/contact sharing
remain disabled in the current native build; no new permissions are declared.

Updated browser notification views bind every read and mutation to the account
displayed by the UI. The server rejects a mismatched expected-account header
before notification work; existing older clients remain compatible. Explicit
Disable records the account's opt-out before awaiting the server and never
unsubscribes the shared origin subscription, so a late old-account action
cannot remove another account's browser registration. A failed server
request is not reported as confirmed disabling. Previously dispatched
notifications are not recalled by this API.

Android serializes registration, rechecks consent/session and disabled state
after obtaining the provider token and after server registration; explicit
disable suppresses local presentation before awaiting server acknowledgement.
The immediate authenticated onboarding refresh and scheduled refresh no
longer duplicate the initial registration. iOS rechecks current session and
permission around asynchronous registration and suppresses foreground
presentation after a local withdrawal. OS-delivered background notifications
and the final signed-provider behavior are separate acceptance checks.

Synthetic browser tests cover the account-bound request, stale shared cookie,
late disable, opt-in/denial, read-only media permission observation, and
cancellation after sign-out. Disposable PostgreSQL tests exercise real
account-bound inbox reads and mutations for Web, Android and iOS sessions.
Native unit tests cover presentation, consent and hardware label decisions;
actual hosted native builds remain required. No physical permission grant,
live provider registration, production migration or release setting change
is needed for these checks.
