-- Live payments are isolated from test credits and activity points.
-- Installing these tables does not authorize checkout or enable charging.
CREATE TABLE production_payment_orders (
 id text PRIMARY KEY,
 user_id text NOT NULL REFERENCES users(id),
 product_id text NOT NULL,
 provider text NOT NULL CHECK(provider IN ('stripe','google','apple')),
 credits integer NOT NULL CHECK(credits BETWEEN 100 AND 1000 AND credits % 100=0),
 currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
 amount_minor integer NOT NULL CHECK(amount_minor > 0),
 receipt_id text NOT NULL,
 created bigint NOT NULL,
 UNIQUE(provider,receipt_id),
 CHECK(product_id='points_'||credits::text)
);
CREATE INDEX production_payment_orders_owner ON production_payment_orders(user_id,created DESC);
CREATE TABLE production_payment_adjustments (
 provider text NOT NULL CHECK(provider IN ('stripe','google','apple')),
 event_id text NOT NULL,
 receipt_id text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('refund','dispute')),
 cumulative_refund_minor integer NOT NULL CHECK(cumulative_refund_minor >= 0),
 created bigint NOT NULL,
 PRIMARY KEY(provider,event_id)
);
CREATE INDEX production_payment_adjustments_receipt ON production_payment_adjustments(provider,receipt_id);
-- Authorizations are granted only by an independently verified operator.
-- No runtime INSERT/UPDATE/DELETE grants on this table.
CREATE TABLE production_payment_authorizations (
 user_id text PRIMARY KEY REFERENCES users(id),
 verified_at bigint NOT NULL,
 expires_at bigint NOT NULL CHECK(expires_at > verified_at),
 revoked_at bigint
);
