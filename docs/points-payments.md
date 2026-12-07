# Schoolday points and payments — test pilot

## Pricing
MYR 0.10 per point; 100 to 1,000 points per order in steps of 100 (RM10–RM100). Product IDs points_100, points_200, ... points_1000. The server-owned catalog is apps/messaging/points-catalog.json. Native storefront prices must match configured Malaysian price tiers; never calculate the amount to charge on the client. The historical signed public quiz policy v1 is a prototype fixture and does not grant or deduct live purchased points.

## Platform rules
- Web: Stripe Checkout (card and FPX), server-created sessions.
- Android: Google Play Billing one-time consumables, with server-side Google Play Developer API verification, account binding and consumption after ledger commit. Pending.
- iOS: StoreKit consumables, verified App Store signed transactions and server-side transaction/account binding, finish after ledger commit. Pending.
- Stripe in native apps: disabled. Only implement when the applicable regional program/entitlement permits it; Apple Pay and Google Pay are not substitutes for native store billing.
- Purchased credits must not expire, be redeemable for cash, be transferred between users or used in wagering or random paid rewards.

## Enable web test checkout
Set the following in /etc/schoolday/messaging.env on the API server; never commit credentials:
- STRIPE_SECRET_KEY: a Stripe **test** secret key starting sk_test_
- STRIPE_WEBHOOK_SECRET: the signing secret for the endpoint https://api.schoolday.my/v1/payments/stripe/webhook in Stripe test mode
- SCHOOLDAY_PARENT_TEST_EMAILS: comma-separated, independently approved adult parent tester email addresses (also in the existing adult pilot allowlist).
- Enable card and FPX in the Stripe test account. Use test payments only.
Rebuild the API container and reload the Caddy configuration. Subscribe to checkout.session.completed, checkout.session.async_payment_succeeded, charge.refunded and charge.dispute.created. Missing configuration disables checkout. Live Stripe keys are intentionally rejected. A browser return never credits points; only signed matching paid test events credit the account. Sign back in after checkout to refresh the balance (sessions are memory-only). Refund/dispute events conservatively reverse the whole order, including partial refunds; manual review is required for corrections or won disputes. Credits and reversals are unique per order, with transactional SQLite writes.

## Next gates before charging real money
1. Complete verified guardian/parent relationships; adult pilot approval is not guardian verification. Children may request points from their verified parent, never purchase directly. No child flow exists yet.
2. Add native StoreKit and Play Billing clients and verified server adapters, store product setup, receipt replay protection, refunds/revocations and sandbox tests. Native clients show read-only catalog/balance today.
3. Add server-authorized feature fulfillment and atomic debit/refund. The catalog lists planned costs, but no paid action currently deducts points; never charge for a preview or missing feature.
4. Complete privacy and consumer/payment review, real-money settlement/reconciliation, refund handling, account deletion and transaction support, store review, backups and independent security testing. Never enable production charging by merely changing a key.
5. Test zero-balance users: messaging, login, school notices, essential learning, safety, support and profile corrections must remain available. Free starter avatar/nickname; paid customization only. No purchase reminders aimed at children.
