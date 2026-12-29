# Production migration runner (Schoolday)

The production API continues to use `schoolday_runtime`. Never give it ownership, CREATE rights or migration credentials. The migration manager runs on the trusted Ubuntu operator server, not in the API container or GitHub Actions.

## Configure once

Back up the correct DigitalOcean PostgreSQL database `schoolday` and verify the backup. Use an authorized migration owner (e.g. doadmin if it owns the current objects). A newly created migrator may need ownership transferred by an administrator; do not blindly transfer or drop objects. Restrict database trusted sources to the server. In the server checkout, use `cd apps/api && npm install --omit=dev --no-package-lock --no-audit --no-fund` until a synchronized lockfile is committed. A stale local lockfile can cause npm ci to fail with EUSAGE; do not generate or commit lockfiles from the managed production checkout. Check `git status --short` and move any untracked stale lockfile outside the checkout before managed synchronization. Once a synchronized lockfile is committed and tested, use `npm ci --omit=dev`. Run commands from the repository root.

Create /etc/schoolday/migration.env, owner-only mode 600, owned by the Linux user running the commands. Do not put it in Git or share its contents. Use an editor rather than writing secrets into shell history:
```
SCHOOLDAY_MIGRATION_DATABASE_URL='postgresql://MIGRATION_OWNER:URL_ENCODED_PASSWORD@DATABASE_HOST:25060/schoolday?sslmode=verify-full'
SCHOOLDAY_MIGRATION_DATABASE_CA_CERT='-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----'
SCHOOLDAY_DB_AUTO_MIGRATE=no
```
The actual CA and database host must be taken from the correct database cluster. TLS verification remains enabled.

Run:
```
bash scripts/server-runner.sh db-check
```
It prints each installed/pending migration and the full plan SHA256. A pending plan returns nonzero. Review all pending SQL and confirm the backup, then put these two values in the protected configuration:
```
SCHOOLDAY_DB_BACKUP_CONFIRMED=yes
SCHOOLDAY_DB_APPROVED_PLAN=PASTE_EXACT_PLAN_SHA256
```
Run `bash scripts/server-runner.sh db-migrate`. The manager applies the reviewed 001–006 manifest and required runtime grants in one transaction, under the same PostgreSQL advisory lock as the legacy migrator. It rolls back on errors and reports a fixed stage, migration filename and SQLSTATE, not raw database messages. Existing history must be an exact checksum-matching prefix. Do not edit already applied migrations or fabricate ledger records. A future migration must extend the reviewed policy and be reapproved. Backup confirmation is an operator attestation, not automated backup verification.

Then run `bash scripts/server-runner.sh db-verify` and `bash scripts/server-runner.sh db-permissions`. A pre-existing unsafe runtime grant (schema CREATE, ledger writes, scan approval) requires separate administrator review; the manager will not silently revoke unrelated access. It resolves actual identity sequence names.

## Verify a managed backup before approving a migration

1. Record the source cluster, database, backup identifier, and recovery timestamp in the restricted operations record. Use a backup within the approved recovery point window. Do not put credentials, dumps, or row contents into Git, CI artifacts, or chat.
2. Restore into a separate, access-restricted recovery target, never over the source. Keep the target disconnected from production applications, queues, payment providers, and notifications. For a logical archive, record a SHA-256 checksum when it is created and verify it before restoring. A provider-managed snapshot does not require exporting its contents.
3. On the recovery target, compare the schema migration manifest and aggregate account, institution-room, and ledger reconciliation results against the agreed reference at the recovery timestamp. Verify expected ownership and runtime grants separately; the synthetic CI test deliberately omits ownership and grants. Record restore elapsed time against the approved recovery time objective.
4. If the restore or reconciliation fails, leave migration backup approval unset and investigate. After a successful rehearsal, remove the recovery target according to the approved retention policy; changing the production target or promoting the restore is a separate decision.

## Automation and deployment

- The existing cloud-check invokes read-only schema and grant checks if the migration configuration exists. Set SCHOOLDAY_DB_AUTO_MIGRATE=yes only after approving the exact plan and confirming a backup. A different plan is never automatically approved. Automatic migration uses the same atomic path; a healthy approved database does not need further GRANT statements.
- Set DigitalOcean Autodeploy OFF for schoolday-api and schoolday-app (keep the independent landing site as desired). The API and web app cannot be deployment-gated while direct push Autodeploy remains enabled. The runner does not alter these settings itself.
- Run `bash scripts/server-runner.sh db-release` after database verification. It checks both configured DigitalOcean sources, clean synchronized main, and current deployment status. It requests API deployment first, then on a later invocation verifies its active commit and public schema/community readiness before requesting the web app deployment. It never counts a requested deployment as complete. The doctl context schoolday must be authenticated and authorized to create deployments. Because DigitalOcean deploys the branch head, do not push conflicting revisions during a managed rollout; the active hash is checked on each invocation.
- `bash scripts/server-runner.sh db-rollout` combines the configured migration policy and the gated deployment request. It may be scheduled independently on the operator server; each invocation advances only one deployment stage. The existing central cloud watchdog does not automatically dispatch this command.
- GitHub Actions web release build and Android/iOS upload workflows verify the deployed API schema plan and community readiness before publication. Development tests and builds remain independent. Direct DigitalOcean Autodeploy and manually triggered store uploads outside these workflows can bypass the gate.

Read-only endpoint: /health/schema returns ready and the exact schema manifest hash if the deployed API's migration ledger matches. /health/community verifies community prerequisites. Neither proves an actual authenticated group join. Test with a real authorized account after completing rollout. Private Spaces needs separate smoke testing and reviewed upload scanning; do not enable public file uploads as a side effect.

If any check fails, do not change migration checksums, disable TLS, delete data, or promote schoolday_runtime. Correct the diagnosed administrator permission/ownership issue and retry.

### Mobile signing preflight
The signed Android and iOS release workflows check for unpublished release inputs first. If changed, a separate inexpensive Ubuntu job checks the exact checkout/current main and live schema, community, readiness and authentication before permitting signing. A blocked preflight does not run the signed build or upload; ordinary non-live Android/iOS development CI is independent. The final live schema and exact-main CI checks still run immediately before upload. Listing jobs retain their platform-specific failure policy and current-main guard. When the authorized database/API rollout has completed, the existing exact-main schema publication retry recognizes a failed preflight as well as a failed final schema check. GitHub reruns the failed job and its dependents ([GitHub rerun documentation](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs)); do not retry an obsolete commit. This change neither performs nor authorizes a migration.

### Schema health timeout recovery
A 504 from `/health/schema` is not proof of unapplied migrations. Verify the local database (`db-verify`) and active DigitalOcean deployment. The API now shares a single in-flight ledger probe, caches only the immutable deployed migration manifest, returns a bounded 503 on a stalled probe, and exposes the same check at `/v1/health/schema` for ingress diagnostics. No successful ledger result is cached or substituted for live verification. The runner may request guarded recovery on HTTP 504 only with verified database and existing source/deployment safeguards. A timeout on an already-current deployment remains an operational fault to investigate; do not bypass the release gate.

The publication recovery check also recognizes a failed final exact-main CI gate only when the specific upload/deploy step and success-marker step were skipped, the live schema check succeeded, and no other job failed. It retries only the latest eligible current-main run after fresh schema and all five exact-main CI checks pass. The original retry cap and cooldown remain; obsolete revisions, cancellations, attempted uploads and unrelated failures are not automatically retried. No manual publication or release-gate bypass is introduced.
