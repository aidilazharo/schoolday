# Production notifications — setup and acceptance

## Scope
Authenticated private and group messages produce one durable inbox entry per recipient, with deduplication on retries and no alert to the sender. Device delivery jobs are written in the same transaction. The API starts a bounded retry worker when at least one provider is configured. Invalid device tokens are removed, successful jobs are deleted, and failed jobs retry up to six attempts. Delivery is best-effort, not guaranteed; generic alerts contain no sender, institution, message text or personal data. Inbox is available without push permission. Device subscriptions are bound to the authenticated session and removed on server logout/revocation. Clients refresh native tokens when signed in; after offline sign-out an already queued generic alert may still arrive. No background calls, task reminders, ranking or points event triggers, group mute, or chat-specific deep links are implemented in this increment.

## Database and release
Review and back up PostgreSQL. Run db-check, approve the new exact manifest checksum in /etc/schoolday/migration.env after backup verification, then db-migrate, db-verify and db-release. Pending migrations may include 009, 010 and 011. Do not reuse the old checksum. Repeat db-release after the API deployment completes. Run release-status; do not bypass the production schema gate.

## DigitalOcean API environment (runtime only)
Web Push: generate a VAPID key pair once using `npx web-push@3.6.7 generate-vapid-keys --json`. Set SCHOOLDAY_VAPID_PUBLIC_KEY, SCHOOLDAY_VAPID_PRIVATE_KEY (encrypted secret) and SCHOOLDAY_VAPID_SUBJECT=mailto:cs@schoolday.my. Do not rotate without re-enrollment. HTTPS/service worker required. iOS browser Web Push requires a compatible Home Screen web app.
Android: create Firebase project and register Android app com.schoolday.aidilazhar. Enable Cloud Messaging HTTP v1. Create a restricted service account with permission to send FCM messages (Firebase Cloud Messaging API Admin or narrower custom role). Set SCHOOLDAY_FCM_PROJECT_ID and SCHOOLDAY_FCM_SERVICE_ACCOUNT_BASE64 (recommended; entire service account JSON encoded as a single Base64 line, encrypted runtime secret). Existing SCHOOLDAY_FCM_SERVICE_ACCOUNT_JSON remains supported if Base64 is not set. Remove the obsolete raw JSON value after switching; malformed Base64 disables FCM rather than falling back to old credentials. The key must belong to the configured Firebase project. On macOS, run `base64 -i "NEW-KEY-FILENAME.json" | tr -d '\\n' | pbcopy` using a newly issued key; paste directly into the encrypted API environment variable. Base64 is not encryption. Revoke any exposed key before configuration. No service account credentials in app/CI public variables.
iOS: enable Push Notifications on explicit App ID com.schoolday.aidilazhar. Generate an APNs-enabled .p8 key, obtain Key ID and Team ID. Set SCHOOLDAY_APNS_KEY_PEM (encrypted secret, full .p8), SCHOOLDAY_APNS_KEY_ID, SCHOOLDAY_APNS_TEAM_ID, SCHOOLDAY_APNS_TOPIC=com.schoolday.aidilazhar, SCHOOLDAY_APNS_ENV=production for TestFlight/App Store. Use separate sandbox deployment for development signing; do not mix device environments.
No additional DigitalOcean worker component is required for this implementation; the API hosts the delivery loop. Permit HTTPS outbound to FCM, OAuth, approved web push endpoints and APNs HTTP/2. No inbound ports needed. Configure secrets in the API component only. Never log credentials or commit them.

## GitHub Actions
Under repository Settings → Secrets and variables → Actions → Variables, add the four PUBLIC Android app values from google-services.json:
SCHOOLDAY_FIREBASE_APP_ID (client_info.mobilesdk_app_id)
SCHOOLDAY_FIREBASE_API_KEY (api_key.current_key)
SCHOOLDAY_FIREBASE_SENDER_ID (project_info.project_number)
SCHOOLDAY_FIREBASE_PROJECT_ID (project_info.project_id)
The Gradle build emits Firebase resource values directly. No google-services.json or private key needs to be committed.
For iOS, regenerate the App Store distribution provisioning profile after enabling Push Notifications; replace APPLE_PROVISIONING_PROFILE_BASE64 in Actions secrets. Set SCHOOLDAY_IOS_PUSH_ENABLED=true in Actions variables. The signed archive verifies the profile has production aps-environment and explicitly signs with Schoolday-Push.entitlements. Existing disabled builds remain buildable.
Configure variables before publishing this source; release-change compares source revisions, not secret/variable changes. If already published without push configuration, make a reviewed new source release after setting variables.
Use existing publishing runner and signed Play/TestFlight builds, not sideloaded previous versions. Verify API schema before store upload.

## End-to-end acceptance
1. On a signed-in device open Notifications (Web bell or Me/Connect menu). Inbox loads and shows unread count. Enable / refresh push, grant OS permission and confirm registered. Send test notification and confirm device receives generic alert while foreground, background and locked.
2. Send private and group messages from a second synthetic account. Recipient receives one inbox entry per message even after retry. Sender/stranger receives none. Test read state, offline retry, revoke session, disable push, OS denial, invalid tokens, and account switch.
3. Test Web browser and installed iOS web app separately; permission denial must not break messaging. Android requires Play services; iOS needs a physical device signed with correct push entitlement. Tap notification opens app; use Notifications inbox for history.
4. Monitor sanitized API logs for provider failures. A queued test is not proof of provider delivery. Provider config booleans mean settings present (and FCM credential format validated), not connectivity verified. Keep SD-025 in progress until real-device acceptance.

## Institution-branded alerts (SD-079)
Migration 014 adds opt-in `show_institution` per registered device. After registration, enable Show institution name and logo in Notifications. Group alerts use verified current membership and institution metadata at delivery time, body `You have a new notification.`; private/test alerts stay generic. Android and supported browsers display a bundled institution crest (currently SK Cyberjaya, SMK Cyberjaya, Universiti Malaya); unknown logos use platform default. iOS uses the institution title with the unchanged system app icon; optional rich attachments are unfinished. Institution names can disclose membership, so the default is generic and rebinding a device resets the preference. Verify runtime grants and the exact migration plan (013 and 014); do not bypass release gates. Test all providers, lock-screen privacy, revoked membership and fallback. No real-device acceptance yet.

## Permission onboarding and Android branding
Signed-in users are offered notification permission and registration automatically where OS rules permit. Web permission requires a user gesture. Respect refusal and explicit disable; request camera, microphone, Bluetooth, nearby network and media permissions contextually only for supported features. Android uses a dedicated monochrome Schoolday notification glyph; Play metadata still requires operator review. Startup retries do not bypass authentication or production schema gates. See SD-080–082 for pending validation.

### Notification logo fallback
Use the institution crest only when it is available in bundled client artwork. Otherwise keep the authorized institution title and use the Schoolday logo. Generic and privacy-redacted notifications use Schoolday branding. Android retains the Schoolday small glyph and uses the rendered launcher artwork as the fallback large icon. Web precaches a PNG copy of the existing app logo and checks the local institution asset before selecting it. iOS continues to use the system app icon. Actual icon layout depends on OS/browser and lock-screen settings.

### Sub-group notifications (SD-070, SD-071, SD-079)
For a class, faculty, club or other subgroup, display its canonical subgroup name as the notification title, the parent institution crest (Schoolday logo if unavailable), and `You have a new notification.` as the body. Generic/private/test notifications and disabled branding remain Schoolday-only. Existing institution notifications keep the institution title. The presentation helper supports server-derived `subgroup_authorized` and `subgroup_name`; future subgroup delivery must verify active membership in the exact session and parent institution and populate these fields from trusted database records, never from client payload or message text. Do not send subgroup events to parent-only members or previous cohorts. The subgroup service and dispatch integration are pending; this commit does not enable live subgroup delivery. iOS retains the standard app icon.

### Default titles on updated clients
New registrations from updated iOS, Android and web clients request institution titles by default (migration 014 must already be present). Existing per-account/device preferences are retained, even across session refreshes. A device rebound to another account starts generic; the new account can choose institution titles under the collapsed Notification privacy section. Older clients retain their previous generic default. The optional privacy action is free and is not required for new registrations. Message text and sender names stay hidden; unauthorized and private/test alerts remain generic. OS lock-screen settings apply. Existing users who previously had generic titles can use the privacy action; do not silently overwrite existing preferences. Real-device and CI acceptance remain pending.

## iOS group logo on the lock screen (communication notifications)
APNs now sends a mutable-content alert with a bundled logo key and opaque room identifier for opted-in, authorized group notifications with supported artwork (SK Cyberjaya, SMK Cyberjaya, Universiti Malaya). The notification service extension uses the existing bundled logo data and Apple's incoming communication intent; no remote image URL, sender identity or message text is exposed. Unbranded, unknown-logo and failed extension notifications remain ordinary Schoolday alerts.

To enable the signed extension:
1. In Apple Developer Certificates, Identifiers & Profiles, enable Communication Notifications for the parent App ID `com.schoolday.aidilazhar` and regenerate its App Store distribution provisioning profile. Replace GitHub Actions secret `APPLE_PROVISIONING_PROFILE_BASE64`.
2. Register explicit extension App ID `com.schoolday.aidilazhar.NotificationService`, create an App Store distribution provisioning profile using the same distribution certificate and team, and set its base64-encoded file in GitHub Actions secret `APPLE_NOTIFICATION_PROFILE_BASE64`.
3. Set repository variables `SCHOOLDAY_IOS_PUSH_ENABLED=true` and `SCHOOLDAY_IOS_COMMUNICATION_NOTIFICATIONS=true`. Trigger the iOS signed release and install the new build. APNs topic remains the parent app bundle ID.
4. Verify on a physical iPhone, with institution branding enabled, that a new group alert shows the group avatar and generic message body. Verify opt-out, unknown artwork, timeout and normal notification fallback. Apple controls final lock-screen presentation and may also show the small app badge.

The opt-in build preserves existing signed releases when not configured. Existing installed binaries cannot render the communication avatar until replaced. No database migration is required.

### Non-live communication notification validation

The APNs payload is derived from the current server-authorized group metadata
and the device's stored privacy preference. The optional iOS communication
extension accepts only the generic activity body, a bounded well-formed
display title, a known bundled logo key and an exact matching ASCII thread
identifier. Unknown/missing artwork preserves a safe institution title using
the normal Schoolday app icon; invalid private text, subtitle or arbitrary
attachments are never enriched. Every completion is request-scoped, so a
late donation callback cannot finish a newer request after a timeout. These
checks do not require or change the signing/communication opt-in setting.

The ordinary simulator test target compiles the actual service source and
generated logo data, and exercises privacy fallback and request-scoped
completion. Main's native job also builds the opt-in extension without
signing. Disposable PostgreSQL tests cover same-account registration and
explicit privacy settings, cross-account fallback, independent sessions,
subgroup and parent membership and hidden-message rechecks. Provider delivery,
the final OS-rendered avatar, live migration and store/device acceptance
remain separate; no production service is required by these tests.
