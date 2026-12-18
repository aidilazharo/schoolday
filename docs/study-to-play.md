# Study to Play
## Implemented
The iOS, Android and web source trees include a clearly labeled, free offline practice preview. The preview is not mounted in the current public client entry points; this development work does not enable it for release. Three age bands, 36 bundled arithmetic/algebra questions, shuffled questions/options, 1/3/5/10 correct answers and a 15/30/60/120-minute simulated grant. Wrong answers do not advance. No points, payments, persistent personal data or changes to device controls. Mobile practice works without internet; web requires its application shell to be loaded/cached. Preview timers are process-local and use monotonic clocks. Restart discards preview state. This is NOT actual device access enforcement.
## Automated preview check
From `apps/app` with Playwright Chromium installed, run
`node scripts/check-study-to-play-preview.mjs`. It mounts only the isolated
preview fixture, with network requests outside localhost blocked. It verifies
quiz progress and wrong-answer feedback, monotonic expiry after a suspended
tab resumes, no per-second live-region announcements, and reset. There is no
change to public navigation or device enforcement.
## Native readiness and required gates
- iOS: request Family Controls distribution entitlement for app and Device Activity Monitor extension in Apple Developer. Use child authorization through Family Sharing, guardian-controlled selection of individually reviewed nonessential apps, named ManagedSettings store, DeviceActivity interval-end extension and shared policy storage. No entitlement is added to current signing configuration. Readiness probe is inactive; no authorization requests or shields are issued.
- Android: ordinary Play installation cannot obtain device-owner control. Use an explicitly enrolled dedicated managed test device, a registered DPC/admin receiver, approved recreational package allowlist, DevicePolicyManager.setPackagesSuspended, and tested expiry/reboot restoration. No device admin receiver, package suspension, screen pinning or accessibility interception is enabled. Readiness probe is inactive.
- Verified parent-child identity, guardian approval and secure offline parent recovery must precede any enforcement. Restrict only reviewed recreational applications, not the launcher, dialer, contacts, emergency, education, Schoolday, medical or accessibility services. Never alter OS PIN/biometric authentication, disable emergency access, or make release dependent on purchased points. Do not restore old demo identity or five-point skip mechanisms.
- Test physical devices, offline operation, app termination, reboot, time changes, permission revocation, emergency access, explicit parent override, and recovery from timer/extension failure before enabling real restrictions.
- Source of truth: shared/study-to-play/quiz.json. Update the three bundled bank files together. Answers are public educational practice content, not security credentials. The preview does not persist access grants or authorize a real unlock.
## Official references
https://developer.apple.com/documentation/familycontrols/requesting-the-family-controls-entitlement
https://developer.apple.com/documentation/managedsettings/connectionwithframeworks
https://developer.android.com/work/dpc/security
