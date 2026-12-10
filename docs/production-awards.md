# Production Awards
All three clients expose Wallet, Credentials, Portfolio and Career under Awards.
- Wallet: server-calculated non-cash activity balance and recent 100 welcome, quiz and game entries. Paid credits, purchases, transfers and cash redemption remain disabled.
- Credentials: create/edit/delete private self-reported certificate or qualification records. This is not a verified credential issuance service.
- Portfolio: create/edit/delete private project records with planned, in-progress and completed status.
- Career: create/edit/delete private goals and applications with planned, applied, interview, offer and closed status. No live recruitment or job listings.
- Records sync using the authenticated account. No public sharing, attachments or verified institutional credentials. Avoid entering identity documents or sensitive personal information.
- Each record type has a maximum of 100 per account. All database reads and writes are scoped to the verified session, never a client-supplied user ID.
## Production rollout
Migration 007-awards-records.sql is additive and reviewed runtime grants are included in production-db.mjs. Pull main; check the migration plan and verify a recoverable database backup. Update the protected migration.env approved plan only after reviewing the new SHA256 and backup, then run db-migrate and db-verify. Use the existing db-rollout process to deploy the API and web in order. Clients require updated API; records return an unavailable error until the migration is applied. Do not bypass the release schema gate.
## Acceptance checks
Verify a newly registered user sees 100 points (before any quiz/game), and wallet history shows welcome reward. Complete a quiz and game and refresh. Create, edit, delete one record of each type on each platform; sign into another device with the same account and verify sync. Verify a different account cannot read/change/delete another user's record. Check invalid status, offline errors, and older API errors. CI and physical device tests must pass before public testing.
