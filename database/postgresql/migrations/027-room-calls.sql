-- Short-lived authenticated two-party call signalling.
CREATE TABLE room_call_sessions (
 id text PRIMARY KEY,
 room_id text NOT NULL REFERENCES institution_rooms(id) ON DELETE CASCADE,
 contact_id text NOT NULL REFERENCES connect_contacts(id) ON DELETE CASCADE,
 caller_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 callee_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 caller_session text NOT NULL,
 callee_session text,
 video boolean NOT NULL,
 status text NOT NULL CHECK(status IN ('ringing','accepted')),
 offer text NOT NULL CHECK(octet_length(offer)<=16000),
 answer text CHECK(octet_length(answer)<=16000),
 expires bigint NOT NULL,
 CHECK(caller_id<>callee_id)
);
CREATE INDEX room_call_sessions_caller ON room_call_sessions(caller_id,expires);
CREATE INDEX room_call_sessions_callee ON room_call_sessions(callee_id,expires);
CREATE INDEX room_call_sessions_expiry ON room_call_sessions(expires);
