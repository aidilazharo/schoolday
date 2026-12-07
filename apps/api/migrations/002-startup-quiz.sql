-- Non-monetary quiz points; never debit purchased credits.
CREATE TABLE IF NOT EXISTS startup_quiz_attempts (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slot BIGINT NOT NULL,
  correct BOOLEAN NOT NULL,
  delta BIGINT NOT NULL CHECK ((correct AND delta=1) OR (NOT correct AND delta=-1)),
  created BIGINT NOT NULL,
  PRIMARY KEY(user_id,slot)
);
