# Schoolday content API

Standalone Hono / TypeScript Cloudflare Worker for the existing native Swift, Kotlin and React web clients. No changes to client databases or messaging transport. All public content is generated from versioned JSON and delivered through Workers static assets. R2/CDN migration is optional when the catalog grows.

## Run locally
Node.js 22+, npm:
```sh
cd apps/api
npm install
npm test
npm run dev
```
Development manifests are explicitly unsigned unless CONTENT_SIGNING_KEY_PEM is set. Never allow unsigned manifests in production clients.

## Routes
- GET /v1/health
- GET /v1/manifest.json
- GET /v1/manifest.sig.json (signed builds only)
- GET /v1/points/policy.json
- GET /v1/points/versions/v1.json
- GET /v1/quizzes/MY/primary/year-5/mathematics/ms-MY/v1.json

The manifest advertises paths, SHA-256 digests, byte lengths and eligibility metadata. The sample packages are original practice content, not certified curriculum. No real user data belongs in content/.

## Publishing
Change or add source JSON under content/, increment the version, and preserve old immutable packages. Never edit a version after publication. Update the policy effectiveFrom UTC; rebuild/deploy at the intended activation time. A new quiz revision must get a new path/version and coexist with prior versions; the client selects the greatest supported version. The latest policy alias is a snapshot of the currently effective policy at build time. CDN cache for the manifest and policy alias is 60 seconds; versioned files are immutable for one year. A client must retry manifest retrieval if a deployment changes between manifest and signature fetches.

To deploy, authenticate Wrangler to the intended Cloudflare account and set CONTENT_SIGNING_KEY_PEM securely from an Ed25519 PKCS#8 PEM private key. Run npm run deploy. Never commit keys. Distribute the matching public key through a trusted app release, pin its key ID (SHA-256 of SPKI DER), and verify the detached signature over the exact manifest bytes before trusting its digests. Production deployment without a signing key fails. Key rotation needs an explicit client trust update.

## Offline client contract
Verify manifest signature, reject rollback of previously accepted policy/package versions, validate SHA-256 and byte length, then replace local SQLite records in a transaction. Keep last verified data when offline. Do not retroactively change completed actions; reference the policy version in each event. Monetary actions using expired/unknown policy must be queued for validation, not confirmed. Existing hard-coded demo points rules remain unchanged until a separately tested client migration. The policy reflects schema v16: 100 opening points, 10 avatar, 5 skip, 1 like/support/ban, 5 distinct ban voters, 2-hour initial ban doubling to 128 hours, 24-hour ballot validity. Correct practice answers do not mint points.

## Not implemented
Supabase Auth/PostgreSQL, FFMSP settlement, purchase receipt verification, private institutional quiz delivery, real account/relationship sync and native/web download adapters. No dynamic mutation routes or unauthenticated wallet endpoints are exposed. A JSON policy is not a wallet balance or permission grant. A downloadable practice answer is public; do not use it for transferable rewards or formal exams. A production moderation design requires oversight and appeals. Existing app demo auth is not suitable for real students.

## DigitalOcean App Platform infrastructure runtime
Source directory `apps/api`, Node buildpack, build command `npm run build`, run command `npm start`, public HTTP port 8080. Set `HOST=0.0.0.0` and `PORT=8080` at runtime. Liveness `/health`; readiness `/health/ready` requires a successful PostgreSQL SELECT 1. Configure `DATABASE_URL` using the schoolday_api user and schoolday database, and `DATABASE_CA_CERT` with the DigitalOcean CA PEM. Treat database credentials as encrypted runtime secrets; use trusted sources, not unrestricted access. TLS certificate verification is mandatory. Set `SCHOOLDAY_PILOT_ENABLED=false`. Signed public content is available only with the existing trusted Ed25519 key supplied as runtime secret CONTENT_SIGNING_KEY_PEM; do not generate a replacement without coordinating client trust. Account, Brevo and explicit PostgreSQL migration support are described below; messaging and wallet routes are not migrated. A passing readiness check confirms connectivity only, not application readiness. Cloudflare Worker support remains unchanged.

## PostgreSQL 18 and Brevo account pilot
The Node runtime now supports the restricted adult account registration/login/verification/logout routes using PostgreSQL and Brevo. Keep SCHOOLDAY_PILOT_ENABLED=false until independent review, database migration, email smoke test, and end-to-end validation pass. No chat relay, wallet mutation, child accounts, or SQLite data import is provided by this runtime yet. Migration is deliberately separate: install dependencies, set encrypted DATABASE_URL and DATABASE_CA_CERT, then explicitly run SCHOOLDAY_ALLOW_DATABASE_MIGRATION=yes npm run migrate in a trusted runtime console with the approved migration role. Keep canonical database/postgresql/migrations and the standalone apps/api/migrations copy identical; CI checks drift. Do not modify applied SQL. No automatic migration at startup. For a test message only, set BREVO_TEST_RECIPIENT to an address you control, then run SCHOOLDAY_ALLOW_EMAIL_SMOKE=yes npm run email:smoke; this sends a nonfunctional test code and does not create an account. Production settings use BREVO_API_KEY, BREVO_SENDER_EMAIL, BREVO_SENDER_NAME, BREVO_REPLY_TO, SCHOOLDAY_AUTH_SECRET (32 random bytes as hex), SCHOOLDAY_PILOT_EMAILS (explicit adult tester list), SCHOOLDAY_WEB_ORIGINS. Never expose these secrets or real identities in logs or CI. Keep public registration and native distribution gated until the pilot is verified.

### Transactional sender
Use `BREVO_SENDER_EMAIL=cs@schoolday.my`, `BREVO_SENDER_NAME=Schoolday`, and `BREVO_REPLY_TO=cs@schoolday.my` in the API application's runtime environment. The adapter defaults to cs@schoolday.my when no sender is configured, and defaults reply-to to the sender. Existing explicit environment variables override these defaults, so replace the old noreply address in DigitalOcean. Verify the sender in Brevo and authenticate schoolday.my, then confirm actual delivery in the transactional logs and recipient inbox. API acceptance alone does not prove delivery. Keep the adult pilot disabled until delivery and other release checks pass.


## Production deployment controls
Set `SCHOOLDAY_ENV=production` to identify hosting mode without misrepresenting capabilities. Set `SCHOOLDAY_AUTH_ENABLED=true` only after live database privileges and email delivery have been verified. Set `SCHOOLDAY_REGISTRATION_ENABLED=true` and `SCHOOLDAY_REGISTRATION_MODE=public` to open registration without an email allowlist. Explicit `allowlist` mode remains available for restricted deployments. Production defaults to public mode when registration is explicitly enabled with no registration mode specified; registration itself defaults to disabled. Registration defaults to closed; existing verified accounts can request login when authentication is enabled even with registration closed. Explicit new flags override legacy pilot controls; remove legacy variables after migration. Public mode accepts any valid email address from a self-declared adult, subject to verified email OTP, existing identity uniqueness checks, consent and rate limits. No institution privileges, child registration, guardian authorization or paid services are unlocked. Production privacy, retention/deletion, age verification and moderation work remain open; do not treat this as full public-school launch readiness. Keep the same authentication secret. `SCHOOLDAY_WEB_ORIGINS=https://app.schoolday.my`. Use GET `/v1/auth/status` for capability discovery and `/health/ready` for database connectivity. Allowed browser origins receive JSON errors even while authentication is off; untrusted origins remain blocked. Production mode is not a launch certification: messaging, wallets, signed content and guardian features remain independently gated. For the web component use `npm run build:production` and output directory `dist`; legacy build:pilot remains compatible. Deploy API before web; use a network-connected reload to obtain updated shell.

Android and iOS also query `/v1/auth/status` before enabling account actions and hide unavailable messaging/wallet features. Deploy the new API before publishing the next native builds; older servers lacking the status endpoint intentionally fail closed in updated clients.

### Quick quiz v2
- `GET /v1/quiz/quick-practice` downloads a small non-rewarded practice pack including answer IDs, explanations and optional embedded PNG diagrams.
- `POST /v1/auth/startup-quiz/v2` returns an authenticated question with shuffled option IDs/text and optional image, but no answer key.
- `POST /v1/auth/startup-quiz/v2/answer` accepts `slot, bankVersion, questionId, answer` and returns server-validated points and explanation after settlement. The five-minute per-account settlement limit is shared with v1; old clients still work. Keep question IDs and content immutable within a bank version; change the version when editing the scored bank. The small seed bank is general knowledge, not yet age-personalized. Practice points are never awarded. This is not a fraud-proof or cash wallet quiz.

### Malaysia institution directory
`GET /v1/institutions/MY` returns a versioned public JSON catalogue with the eight requested featured entries by default (coverage: featured-only). This is discovery metadata, not room membership. To serve a national snapshot, set `SCHOOLDAY_INSTITUTION_DIRECTORY_PATH` to an approved normalized JSON file on the API host, then restart. Format: `{"schemaVersion":1,"asOf":"YYYY-MM-DD","institutions":[{"id":"stable-source-id","name":"Official name","kind":"school","level":"primary","country":"MY","source":"KPM","state":"Selangor","code":"official-code"}]}`. University records use kind university, level higher, source JPT or MQA. Preserve stable IDs and reconcile featured aliases against official identifiers. No complete national snapshot is bundled; acquire authorized KPM/MyGDX school data and JPT/MQA higher education records and verify coverage, licensing and refresh dates before import. The API never auto-enrolls users or grants a role. The separate room capability must be enabled after PostgreSQL migration, grants and membership provisioning are confirmed.

## App Platform deployment hardening (2026-12-08)
Use the Node buildpack, source directory `apps/api`, build command `npm run build:app-platform`, run command `npm start`, port 8080, HTTP liveness `/health`, host 0.0.0.0. The root Dockerfile is the web app, not the API. A dedicated optional API Dockerfile is supplied for repository-root build context; do not switch an existing buildpack service without reviewing its live spec. The App Platform build explicitly ignores signing secrets and generates unsigned build fixtures; the Node runtime never serves unsigned content as signed. Configure the existing Ed25519 key as a runtime-only encrypted secret. Signing uses a private temporary directory and accepts actual PEM newlines or escaped newlines. Cloudflare production signing remains mandatory and separate.

Before deploying, run `npm run check:runtime` in an authorized runtime environment with the real runtime role and secrets. It checks the signing build, database schema and non-mutating table/identity-sequence privilege queries. It does not apply migrations, grant permissions or send email. Apply approved migrations using a distinct migration administrator and verify least-privilege grants; resolve actual identity sequence names with `SELECT pg_get_serial_sequence('public.institution_room_messages','seq');` and the equivalent for messages. Do not assume sequence names. The optional institution snapshot fails back to the featured directory with a fixed warning; invalid directory data never grants membership. Existing required database/authentication startup checks remain fail-closed. Use `/health/ready` to confirm DB connectivity separately; do not confuse liveness with full feature readiness.

## Private Spaces storage
See [production-spaces.md](../../docs/production-spaces.md) for migration 004, restricted grants, runtime-only configuration, smoke test, and the independently gated owner-only quarantine API. Keep uploads disabled until scanning and reconciliation are ready.

## Production WebRTC calling for verified adults

Deploy migration 027 before enabling. API runtime variables:

```env
SCHOOLDAY_CALLS_ENABLED=true
SCHOOLDAY_STUN_URL=stun:turn.schoolday.my:3478
SCHOOLDAY_TURN_URL=turn:turn.schoolday.my:3478
SCHOOLDAY_TURN_SECRET=<same raw Coturn secret; encrypted runtime setting>
SCHOOLDAY_TURN_CREDENTIAL_TTL=3600
SCHOOLDAY_PUBLIC_PROFILE_ADULT_EMAILS=<existing independently verified adult accounts; no separate call pilot list>
```

Default disabled until migration, TURN relay and physical-device acceptance are verified. The old SCHOOLDAY_CALL_PILOT_EMAILS variable is no longer used. Do not infer adult verification from email registration or NRIC format; student calling requires separate safeguarding acceptance. Both users need an accepted Connect contact and membership in the same active room. Both open the voice/video icon in that room on web; receiver explicitly accepts. No background ringing or native calling yet. The API issues temporary HMAC-SHA1 TURN credentials, never the static secret; offers/answers are bounded and routed through authenticated HTTPS polling. Invitations expire after 90 seconds, accepted calls after 30 minutes. Expired rows are removed on subsequent call actions; configure periodic expired-SDP cleanup before broader rollout. Select Force TURN relay on both devices to verify the Droplet from separate networks. Verify TLS TURN, real-device connectivity, privacy and load before wider release. No recording or media storage. Native Android/iOS, background ringing and group conferencing are pending.
