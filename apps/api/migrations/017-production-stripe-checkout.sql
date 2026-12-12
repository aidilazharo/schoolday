-- Live Stripe checkout intent and an optional, permanent profile theme purchase.
CREATE TABLE production_checkout_intents (
 id text PRIMARY KEY,
 user_id text NOT NULL REFERENCES users(id),
 product_id text NOT NULL CHECK(product_id ~ '^points_([1-9]00|1000)$'),
 amount_minor integer NOT NULL CHECK(amount_minor BETWEEN 1000 AND 10000 AND amount_minor % 1000=0),
 checkout_id text UNIQUE,
 created bigint NOT NULL,
 CHECK(product_id='points_'||(amount_minor/10)::text)
);
CREATE INDEX production_checkout_intents_owner ON production_checkout_intents(user_id,created DESC);
CREATE TABLE production_wallet_spends (
 user_id text NOT NULL REFERENCES users(id),
 feature text NOT NULL CHECK(feature='profile_theme'),
 credits integer NOT NULL CHECK(credits=10),
 created bigint NOT NULL,
 PRIMARY KEY(user_id,feature)
);
