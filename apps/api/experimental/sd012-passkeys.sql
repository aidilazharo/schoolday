-- Internal-only fixture. Not included in production migrations or runtime grants.
CREATE TABLE sd012_credentials (
 id text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 public_key bytea NOT NULL, counter bigint NOT NULL CHECK(counter>=0), created bigint NOT NULL
);
CREATE TABLE sd012_challenges (
 id uuid PRIMARY KEY, account text NOT NULL, action text NOT NULL CHECK(action IN ('enroll','remove','login')),
 session_digest text, binding_digest text, origin text NOT NULL, challenge text,
 code_digest text, target text, expires bigint NOT NULL, attempts integer NOT NULL DEFAULT 0
);
CREATE INDEX sd012_challenges_account_idx ON sd012_challenges(account);
