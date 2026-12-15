# Production API payment module (sandbox only)

The active PostgreSQL API now supports isolated sandbox purchase orders, server-owned packages points_100 through points_1000, a separate sandbox ledger, provider validation and purchase history. Earned points, rankings, free features and gameplay are unchanged. Sandbox credits cannot purchase any entitlement or be withdrawn, transferred or redeemed. No actual money may be collected under this implementation; walletSettlement remains false.

## Migration and release

Migration 012-sandbox-payments.sql creates three new tables. Review and back up the database; run db-check, approve the exact new plan, db-migrate, db-verify and db-release. Run release-status before publishing. Never reuse the previous plan hash or bypass the schema gate.

## Sandbox setup (API runtime variables, not client configuration)

SCHOOLDAY_PAYMENTS_MODE=sandbox
SCHOOLDAY_PARENT_TEST_EMAILS=comma-separated independently verified adult parent tester emails. An account's registration or consent-based family link does not prove guardianship. Do not add unverified accounts.

Stripe: STRIPE_SECRET_KEY=sk_test_... and STRIPE_WEBHOOK_SECRET=whsec_... (both encrypted). Enable test card and FPX in Malaysian MYR checkout. Register https://api.schoolday.my/v1/payments/stripe/webhook for checkout.session.completed, checkout.session.async_payment_succeeded, charge.refunded, charge.dispute.created. Stripe live keys and events are rejected. Signed test events must match the provider-created checkout session, amount, currency, order and payment reference; return URLs never grant credits. Duplicate events cannot credit twice. Any partial or full refund/dispute conservatively reverses the full test order; manual reconciliation for corrections. No real refunds are initiated.

Apple: create ten consumable IAPs with matching IDs and configure sandbox testers. SCHOOLDAY_APPLE_IAP_KEY_PEM (encrypted In-App Purchase key, NOT APNs key), SCHOOLDAY_APPLE_IAP_KEY_ID, SCHOOLDAY_APPLE_IAP_ISSUER_ID. Debug build must verify AppTransaction sandbox environment before launching StoreKit. The API retrieves transaction info directly from Apple's authenticated sandbox API, checks bundle, product, transaction, account token, type, quantity and revocation. Never accept a client-supplied JWS as proof. Finish only after API settlement. Native test credit reconciliation/refund event ingestion is not implemented yet; sandbox balances have no fulfillment value.

### Google Play Billing

Create the ten one-time products from `points_100` through `points_1000` with Malaysian price tiers. Configure license testing and give a restricted Google Play service account permission to read and consume purchases.

On macOS, copy the entire downloaded service account JSON file as a single Base64 string. Replace the filename with your own.

```sh
base64 < "$HOME/Downloads/schoolday-billing.json" | tr -d '\r\n' | pbcopy
```

In DigitalOcean, set `SCHOOLDAY_GOOGLE_BILLING_B64` on the `schoolday-api` service. Paste the clipboard contents without quotes, select **Run time** and enable **Encrypt**. Keep the key out of source control and client builds. The API decodes it directly with the standard `npm start` run command.

Existing deployments can keep the full JSON in `SCHOOLDAY_GOOGLE_BILLING_SERVICE_ACCOUNT_JSON`. A nonblank Base64 value takes priority. Invalid Base64 or an invalid service account disables Google billing even if an older JSON value is present. Push notification credentials are separate.

After deploying, run this in the API console from the directory containing `src/server.mjs`. It prints only a boolean.

```sh
node --input-type=module -e 'import {config} from "./src/payments.mjs"; console.log(config().google)'
```

`true` confirms sandbox mode and a locally readable service account key. Verify Play Console permissions with a license test purchase. Use a debug build with `SCHOOLDAY_BILLING_SANDBOX=true`, an approved parent account and a Google license tester. Cancel if a real payment method appears. Release builds cannot start purchases. The API accepts only completed test purchases bound to the Schoolday account ID and consumes them after ledger commit. Consumption supports retries.

## Acceptance and production gate

Verify Stripe test checkout, signed settlement, duplicate events, tampered signature, mismatch and refund; Google license test pending/complete/consume/retry and account mismatch; Apple sandbox pending/complete/unfinished recovery, wrong account and revocation. Test across accounts, sessions and app restarts. Provider credentials, merchant onboarding, store products and actual test delivery are operator prerequisites.

Before enabling real charges: independently verified parent/guardian entitlement system, explicit production provider configuration, production Apple signed-data trust chain verification and server notifications, Google RTDN/voided purchase reconciliation, Stripe refund/dispute reconciliation including partial refunds, separate live ledger, paid feature fulfillment/atomic debits, consent and refund support, independent security and store review. Do not simply switch API keys. No native Stripe checkout. Do not charge for avatar or nickname features until they work.

## Production credential authentication (read-only)

Set SCHOOLDAY_PAYMENTS_MODE=production and the existing live provider credentials on an isolated API console or staging environment. Run `npm run payments:preflight` from apps/api (or the API deployment working directory). This checks Stripe live Checkout read permission, Google Play OAuth and the ten one-time product IDs, and the Apple production notification history API. Both sk_live_ and rk_live_ keys are supported by this diagnostic. The restricted key needs Checkout Sessions read permission. Apple requires the In-App Purchase key, not APNs. No checkout or purchase is created, no database writes occur, and no keys, provider response bodies, or customer records are printed. Exit code 1 means a provider or catalog check failed. A successful result is not authorization to collect money: Stripe webhook delivery, provider write/consume permissions, Apple signed transaction validation, refund handling, fulfillment and settlement remain unverified. Production wallet routes fail closed until those features are released. Do not switch the active sandbox service to production merely to run this check.

## Production settlement foundation (migration 016)

The new reviewed migration adds isolated immutable production orders and refund/dispute events plus operator-controlled expiring buyer authorization records. The runtime has read-only access to authorization records; normal registration and family invitations do not grant payment eligibility. Settlement primitives require verified provider inputs inside a database transaction, enforce receipt and event replay protection, and handle cumulative partial refunds and out-of-order refund notifications. Disputes conservatively freeze the full order pending review. These primitives do not initiate checkout, authorize a user, or grant spendable credit. They are not yet connected to live provider routes; production remains fail-closed. Apply only via the approved database plan and backup workflow. Existing sandbox and earned activity points remain separate. Before connecting production adapters, establish actual paid fulfillment, authoritative provider verification and reconciliation, buyer authorization procedures, support/refund policy, and end-to-end testing.

## Live Stripe web release (migration 017)

The web profile now uses the current payment API rather than the legacy wallet. Migration 017 adds checkout intent storage and a 10-point permanent decorative profile theme. The theme is a real optional feature on web, not a ranking advantage. Only operator-authorized verified adults may initiate live checkout. After schema approval, provider authentication, review of merchant/refund terms, authorization process and end-to-end testing, explicitly set SCHOOLDAY_PAYMENTS_MODE=production and SCHOOLDAY_STRIPE_LIVE_CHECKOUT=true. Leave the second flag unset/false to pause new checkout while continuing live webhook settlement. Subscribe the live Stripe endpoint to checkout.session.completed, checkout.session.async_payment_succeeded, charge.refunded and charge.dispute.created. Restricted key requires Checkout Sessions create/read and Payment Intents read. Never mix test and live signing secrets. Confirm the first paid checkout, signature rejection, replay, partial refund, dispute and theme debit before broad rollout. Refund or dispute adjustments reduce purchased balance; negative balance disables the decorative theme only. No live native purchases are enabled yet. Google and Apple verification/reconciliation, deployment, and provider end-to-end tests remain release blockers. Do not report full production readiness until those pass.

## Native wallet production-mode display
Android and iOS now distinguish the API's production balance from sandbox credits. Production wallet balances and history can be displayed, but both native checkout paths remain disabled pending provider-specific live verification and reconciliation, store approval, and real-device acceptance. No configuration change alone enables native purchases. Keep sandbox checkout restricted to verified test builds and sandbox responses.

## NRIC adult age purchase eligibility (migration 023)
For new registrations after email verification, and for existing signed-in accounts after a successful owner-only registration NRIC match, persist only a boolean when every valid birth-century interpretation is adult. No raw NRIC or date of birth is stored by this change. An ambiguous or minor age does not grant eligibility. Existing operator revocation or expired manual authorization remains authoritative. This replaces mandatory manual approval for eligible accounts, not independent identity verification, provider receipt verification, platform purchase controls, fraud review or production checkout configuration. Existing registration digests cannot be backfilled into ages; legacy accounts may need to confirm once. Apply both mirrored migration files using the normal schema gate before deploying the API.

## Independent provider readiness

Run `npm run payments:preflight` in the production API console for the strict all-provider check. To check an individual provider without an unrelated provider causing the command to fail, run `npm run payments:preflight -- --provider=stripe`, `--provider=google` or `--provider=apple`. Each command still reports every provider; the selected provider determines the exit code. Apple Sandbox is reported separately and never satisfies production authentication. Empty HTTP 204 catalogue responses are reported as incomplete, never as proof of product availability. Diagnostics expose only allowlisted error categories, not provider messages or secrets.

`GET /health/payments` checks database schema/grants and production provider read authentication, with a single-flight 60-second cache and bounded HTTP wait. Each provider has independent checkout configuration and readiness. The general `/health` endpoint exposes the last fresh payment-health result without making provider calls itself; before the first check or after expiry it conservatively reports false. `walletSettlement` in this health response means that at least one configured provider passed the read-only readiness checks and the local ledger grants are available. It is not evidence of a successful live transaction; `liveTransactionVerified` remains false. Neither health check enables charging, modifies balances, bypasses adult purchase authorization, or replaces receipt/refund verification. Existing native wallet reconciliation still fails closed for accounts with unverified outstanding native orders. Do not treat Apple Sandbox success as production permission.

## All-age native store purchase eligibility (15 December 2026)

This supersedes the earlier adult-only native checkout policy. Existing and new authenticated Schoolday accounts, including younger users and accounts without an adult NRIC flag, may initiate App Store or Google Play checkout when the corresponding production provider is enabled. Store account restrictions, family purchase approvals and pending-payment handling are not bypassed. The backend still requires a completed, authenticated, account-bound provider receipt before granting points, and explicit expired or revoked Schoolday purchase authorizations still block new purchases. No age flags are changed or backfilled. Web Stripe checkout retains adult or independently verified operator authorization; younger users need a verified authorized buyer for web purchases. Sandbox tester controls, ledger separation, refunds and replay protection remain unchanged. No new schema migration is required. Verify family approval, pending/cancelled transactions, completed purchases, account restrictions and cross-account receipt rejection on real devices before production rollout.
