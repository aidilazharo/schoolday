# Account and encrypted messaging pilot

## Scope
The live entry points no longer initialize demo databases, restore demo sessions or offer sample users/password login. Legacy feature and test fixture source remains for future migration, but is not an authenticated live workspace. Registration requires full name, 12-digit Malaysian NRIC (format check and duplicate detection only), email, adult self-attestation and consent. Email OTP proves mailbox access, not legal identity, age, school affiliation or NRIC validity. Login uses email plus a six-digit single-use code expiring in ten minutes. Do not enter real student or child data. This is a limited adult pilot, not a production-ready school platform.

The service uses SQLite on a persistent volume, keyed digests for NRIC and login codes, bounded requests and rate limits, and revocable session tokens. It does not retain the raw NRIC. The keyed digest is still personal information; the secret and database require restricted access and encrypted backups. Full names and emails are retained. Provide an appropriate privacy notice, retention/deletion process and authorization before collecting real personal information. No public account directory or automatic school roles. Obtain consent and assess applicable requirements before enabling registration.

Private chats require the intended recipient to sign in and accept a private pairing code. AES-256-GCM is performed on clients using platform libraries; only ciphertext and routing metadata reach the relay. The conversation ID, message ID and sender ID are authenticated as associated data. The pairing code contains the shared encryption key; share it through a trusted separate channel, never public chat or GitHub. New login sessions expire after 30 days and are restored using a secure browser cookie or device-bound encrypted token; pairing keys remain memory-only; save the pairing code privately to reopen a chat. No forward secrecy, secure multi-device key backup, push notifications, offline delivery, local Wi-Fi/BLE/LoRa transport, production-grade key verification, abuse reporting, account deletion UI, or guardian consent yet. The code must undergo independent security/privacy review and two-device tests before a wider release.

## Deploy on Ubuntu/DigitalOcean
1. Choose an HTTPS API hostname that you control and point DNS at the server. Use a dedicated service host and valid TLS certificate. Bind the container to loopback behind a trusted reverse proxy; do not expose port 8790 publicly.
2. Configure a verified sending domain with Resend and generate an API key. Use a protected environment file outside the repository (mode 0600). Generate a fresh 32-byte hex server secret with openssl rand -hex 32. Keep the same secret across restarts; rotation requires a deliberate migration. Set:
   - SCHOOLDAY_AUTH_SECRET: generated secret
   - RESEND_API_KEY: provider key
   - SCHOOLDAY_FROM: verified sender email
   - SCHOOLDAY_WEB_ORIGINS: comma-separated approved web origins (e.g. https://aidilazharo.github.io)
   - SCHOOLDAY_PILOT_EMAILS: comma-separated email addresses of approved adult testers; required when enabled. Remove a tester to revoke access.
   - SCHOOLDAY_PILOT_ENABLED=false initially; enable only after review and restricting pilot access.
3. From the repository root:
   ```sh
   docker build -f apps/messaging/Dockerfile -t schoolday-messaging .
   docker volume create schoolday-messaging-data
   docker run -d --name schoolday-messaging --restart unless-stopped \
     --env-file /root/schoolday-messaging.env \
     -p 127.0.0.1:8790:8790 -v schoolday-messaging-data:/data schoolday-messaging
   ```
   Configure the reverse proxy for the chosen hostname to forward to http://127.0.0.1:8790; disable request-body logging. Verify HTTPS /health. Do not run multiple independent database instances.
4. Configure GitHub Actions repository variable SCHOOLDAY_API_URL to the HTTPS base URL (no /v1 suffix). Configure the same VITE_SCHOOLDAY_API_URL at Docker build time for separately hosted web builds. Native clients accept only HTTPS. Both store publishing jobs skip when the API URL is missing. Verify the service with synthetic data before distributing. Do not enable public production releases.
5. Dispatch the web, iOS and Android workflows on main after setting the variable. Existing store variables remain the independent publication switches. TestFlight encryption declaration must be reassessed now that AES-GCM messaging uses Apple CryptoKit (OS-provided), and when adding any external encryption implementation. Complete store privacy requirements and add account deletion, guardian/age safeguards and abuse prevention before public release.
6. Register two approved adult test accounts with separate emails; verify codes. On phone A create an invitation targeting phone B's email. Pass the pairing code securely to B and join. Both open the conversation, send and receive a text message online. Test wrong recipient, wrong code, expired code, logout, and loss of network. Do not submit actual identities during automated tests.

Run backend integration tests locally: node --test apps/messaging/tests/*.test.mjs (Node 22+). The messaging CI workflow runs the same tests. Existing local fixture tests are retained but do not validate the live client. Native tests and the browser responsive checks must pass before claiming release verification.

See [hourly publishing](hourly-publishing.md) for release timing and watchdog behavior.

For the schoolday.my hostname deployment, use [domain deployment](domain-deployment.md) instead of exposing a standalone public container.

See [points and payments](points-payments.md) for the test-only wallet. No real-money or child purchases are enabled.

### Web session recheck

In addition to periodic checks, returning to a visible tab or reconnecting
triggers a session check. Overlapping browser events are coalesced. An old
response still cannot replace or clear a newer session, while a current
revocation returns the user to sign-in. The local account-recovery browser
fixture checks both routes using only a synthetic API. This does not verify
live mail, native recovery or real identities.
