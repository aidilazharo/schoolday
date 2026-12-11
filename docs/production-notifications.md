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
