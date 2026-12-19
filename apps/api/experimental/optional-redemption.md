# SD-045 internal redemption experiment

This fixture tests one design: a synthetic points ledger and an optional
avatar update either both commit or both roll back. The amounts are examples
taken from planned catalog entries, not live prices or approved settlement.
The free starter avatar is not debited; the prototype does not accept a
synthetic child's direct optional spend. It does not implement a guardian
purchase approval or request workflow.

Use only a disposable local PostgreSQL instance and the dedicated
`schoolday_optional_redemption_fixture` database. With its temporary
credentials in DATABASE_URL, explicitly set `SCHOOLDAY_DB_LOCAL_TEST=yes`
and run from the repository root:

    node --test apps/api/tests/optional-redemption.integration.mjs

The experiment uses connection-local temporary tables, not migrations or the
app's wallet. It adds no route, payment provider, real balance, entitlement
or production behavior. A production fulfillment model, guardian
requirements, and live acceptance are separate work.

## Separate guardian decision fixture

Run `node --test apps/api/tests/optional-guardian-decision.integration.mjs`
with the same dedicated disposable database. The fixture uses connection-local
temporary tables and fictional identifiers. A child can request a fixed
avatar preset and withdraw a pending request. A guardian can approve or decline
only while the synthetic relationship remains active. Decisions are final;
identical retries do not add an audit event. Revocation blocks new decisions
and retries, but does not erase historical statuses.

A decision is not fulfillment. The test snapshots the separate redemption
fixture before and after approval and verifies that the avatar, balance,
fulfillments, and ledger have not changed. Its existing direct-spend rule for
children remains unchanged. There is no purchase, authorization integration,
settlement, identity verification, or live account in this fixture.
