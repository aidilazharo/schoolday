-- Room-scoped anonymous polls. Membership authorization is enforced by API queries.
CREATE TABLE room_polls (
 message_id text PRIMARY KEY REFERENCES institution_room_messages(id),
 question text NOT NULL CHECK(char_length(question) BETWEEN 1 AND 200),
 options jsonb NOT NULL CHECK(jsonb_typeof(options)='array' AND jsonb_array_length(options) BETWEEN 2 AND 12),
 multiple boolean NOT NULL,
 ends bigint
);
CREATE TABLE room_poll_votes (
 message_id text NOT NULL REFERENCES room_polls(message_id),
 user_id text NOT NULL REFERENCES users(id),
 choice integer NOT NULL CHECK(choice BETWEEN 0 AND 11),
 PRIMARY KEY(message_id,user_id,choice)
);
