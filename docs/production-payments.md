# Production API payment module (sandbox only)

The active PostgreSQL API now supports isolated sandbox purchase orders, server-owned packages points_100 through points_1000, a separate sandbox ledger, provider validation and purchase history. Earned points, rankings, free features and gameplay are unchanged. Sandbox credits cannot purchase any entitlement or be withdrawn, transferred or redeemed. No actual money may be collected under this implementation; walletSettlement remains false.

## Migration and release

Migration 012-sandbox-payments.sql creates three new tables. Review and back up the database; run db-check, approve the exact new plan, db-migrate, db-verify and db-release. Run release-status before publishing. Never reuse the previous plan hash or bypass the schema gate.

## Sandbox setup (API runtime variables, not client configuration)

SCHOOLDAY_PAYMENTS_MODE=sandbox
SCHOOLDAY_PARENT_TEST_EMAILS=comma-separated independently verified adult parent tester emails. An account's registration or consent-based family link does not prove guardianship. Do not add unverified accounts.

Stripe: STRIPE_SECRET_KEY=sk_test_... and STRIPE_WEBHOOK_SECRET=whsec_... (both encrypted). Enable test card and FPX in Malaysian MYR checkout. Register https://api.schoolday.my/v1/payments/stripe/webhook for checkout.session.completed, checkout.session.async_payment_succeeded, charge.refunded, charge.dispute.created. Stripe live keys and events are rejected. Signed test events must match the provider-created checkout session, amount, currency, order and payment reference; return URLs never grant credits. Duplicate events cannot credit twice. Any partial or full refund/dispute conservatively reverses the full test order; manual reconciliation for corrections. No real refunds are initiated.

Google: create ten one-time consumable product IDs, points_100 ... points_1000, with Malaysian price tiers, configure license testing and give a restricted Google Play service account permission to read and consume purchases. SCHOOLDAY_GOOGLE_BILLING_SERVICE_ACCOUNT_JSON is the encrypted full service account JSON. The server accepts only completed test purchases bound to the Schoolday account ID; it consumes after ledger commit and supports retry. Debug builds only: SCHOOLDAY_BILLING_SANDBOX=true when building; explicitly verify Google license tester account and test payment method before proceeding. Cancel if a real payment method appears. Production signed builds do not launch purchases.

Apple: create ten consumable IAPs with matching IDs and configure sandbox testers. SCHOOLDAY_APPLE_IAP_KEY_PEM (encrypted In-App Purchase key, NOT APNs key), SCHOOLDAY_APPLE_IAP_KEY_ID, SCHOOLDAY_APPLE_IAP_ISSUER_ID. Debug build must verify AppTransaction sandbox environment before launching StoreKit. The API retrieves transaction info directly from Apple's authenticated sandbox API, checks bundle, product, transaction, account token, type, quantity and revocation. Never accept a client-supplied JWS as proof. Finish only after API settlement. Native test credit reconciliation/refund event ingestion is not implemented yet; sandbox balances have no fulfillment value.

## Acceptance and production gate

Verify Stripe test checkout, signed settlement, duplicate events, tampered signature, mismatch and refund; Google license test pending/complete/consume/retry and account mismatch; Apple sandbox pending/complete/unfinished recovery, wrong account and revocation. Test across accounts, sessions and app restarts. Provider credentials, merchant onboarding, store products and actual test delivery are operator prerequisites.

Before enabling real charges: independently verified parent/guardian entitlement system, explicit production provider configuration, production Apple signed-data trust chain verification and server notifications, Google RTDN/voided purchase reconciliation, Stripe refund/dispute reconciliation including partial refunds, separate live ledger, paid feature fulfillment/atomic debits, consent and refund support, independent security and store review. Do not simply switch API keys. No native Stripe checkout. Do not charge for avatar or nickname features until they work.
