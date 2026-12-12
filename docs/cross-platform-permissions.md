# Schoolday device permissions

Notification permission is now requested independently of APNs, FCM and Web Push provider configuration. In Notifications & permissions, first allow OS/browser notifications, then register push when the service is ready. Denying access does not prevent login or chat. Android and iOS provide links to system settings. Web users manage permission in site settings. Existing generic lock-screen notification content is unchanged.

Private conversation pairing QR input is opt-in. iOS uses VisionKit's live QR scanner and requests camera access; Android delegates to the system camera or scoped image picker and decodes locally with ZXing; compatible web browsers use BarcodeDetector and a camera stream, stopped on successful scan, cancellation, timeout or unmount. Unsupported devices can paste the code. Only UUID plus 64 hexadecimal characters are accepted; users still explicitly join the conversation. QR contents contain the private conversation key: share only through a trusted channel. No camera frames or QR contents are uploaded by the scanners. This is not one-time account/device linking.

Nearby Wi-Fi still requires accepted private conversations with both devices active. Bluetooth, audio/video calling, media transfer, location/contact sharing and biometric app lock are not completed by this change. Do not declare unused sensitive permissions.

## Acceptance checklist (not yet executed)
- iOS: clean install; allow/deny camera and notifications, verify Settings entries, scan valid/invalid QR, cancel and reopen, verify no camera remains active.
- Android: Android 13+ allow/deny notification; provider unavailable still permits OS authorization; camera/image picker scan and cancellation; older Android notification settings; no broad photo/storage permission.
- Web: HTTPS supported browser scan, denied camera, 60-second timeout, navigation/unmount, unsupported browser paste fallback, notification permission independent of provider readiness.
- All: registration remains opt-in; verify actual push delivery only with configured production providers and signed builds; verify private QR never joins automatically; no sensitive lock-screen content.
