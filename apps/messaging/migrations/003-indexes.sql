CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);
CREATE INDEX IF NOT EXISTS challenge_expiry ON challenges(expires);
CREATE INDEX IF NOT EXISTS conversation_recipient ON conversations(recipient);
