# SD-044: Settlement verification scope

The automated settlement suite uses fictional, already-verified receipts and
an in-memory database adapter. It covers server-owned packages, matching
amounts, duplicate purchase and adjustment delivery, partial and full
refunds, and provider isolation. Stripe, Apple and Google may have identical
reference strings; an adjustment from one must never change another's order.
It does not exercise provider APIs, credentials, checkout, or real money.

This does not certify production payments. The remaining acceptance includes
provider-authorized test transactions, family purchase and verified purchaser
controls, provider-authenticated refund and void reconciliation, and approved
paid fulfillment. A read-only provider readiness result would not verify
delivery, settlement, or authorize live charging. No payment, release, store
or policy configuration is changed by this test.
