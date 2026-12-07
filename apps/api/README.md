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
Source directory `apps/api`, Node buildpack, build command `npm run build`, run command `npm start`, public HTTP port 8080. Set `HOST=0.0.0.0` and `PORT=8080` at runtime. Liveness `/health`; readiness `/health/ready` requires a successful PostgreSQL SELECT 1. Configure `DATABASE_URL` using the schoolday_api user and schoolday database, and `DATABASE_CA_CERT` with the DigitalOcean CA PEM. Treat database credentials as encrypted runtime secrets; use trusted sources, not unrestricted access. TLS certificate verification is mandatory. Set `SCHOOLDAY_PILOT_ENABLED=false`. Signed public content is available only with the existing trusted Ed25519 key supplied as runtime secret CONTENT_SIGNING_KEY_PEM; do not generate a replacement without coordinating client trust. This infrastructure runtime does NOT implement account, messaging, wallet, Brevo, or PostgreSQL schema migrations. A passing readiness check confirms connectivity only, not application readiness. Cloudflare Worker support remains unchanged.
