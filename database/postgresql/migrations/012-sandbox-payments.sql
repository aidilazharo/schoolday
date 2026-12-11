-- Isolated sandbox credits: never part of activity points or production money.
CREATE TABLE sandbox_payment_orders (
 id text PRIMARY KEY,
 user_id text NOT NULL REFERENCES users(id),
 product_id text NOT NULL CHECK(product_id ~ '^points_([1-9]00|1000)$'),
 credits integer NOT NULL CHECK(credits BETWEEN 100 AND 1000 AND credits % 100=0),
 amount_sen integer NOT NULL CHECK(amount_sen=credits*10),
 provider text NOT NULL CHECK(provider IN ('stripe','google','apple')),
 checkout_id text UNIQUE,
 receipt_id text UNIQUE,
 status text NOT NULL CHECK(status IN ('pending','paid','reversed')),
 created bigint NOT NULL,
 CHECK(product_id='points_'||credits::text)
);
CREATE INDEX sandbox_payment_orders_owner ON sandbox_payment_orders(user_id,created DESC);
CREATE TABLE sandbox_payment_ledger (
 order_id text NOT NULL REFERENCES sandbox_payment_orders(id),
 kind text NOT NULL CHECK(kind IN ('credit','reversal')),
 delta integer NOT NULL CHECK(delta BETWEEN -1000 AND 1000 AND delta<>0),
 created bigint NOT NULL,
 PRIMARY KEY(order_id,kind)
);
CREATE TABLE sandbox_payment_reversals (
 receipt_id text PRIMARY KEY,
 created bigint NOT NULL
);
