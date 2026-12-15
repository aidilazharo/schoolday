-- Account-scoped hiding and one reaction per member.
CREATE TABLE room_message_reactions (
 message_id text NOT NULL REFERENCES institution_room_messages(id) ON DELETE CASCADE,
 user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 emoji text NOT NULL CHECK (emoji IN ('👍','❤️','😂','😮','😢','🙏','🔥','🎉','😍','👏','😡','💯')),
 PRIMARY KEY(message_id,user_id)
);
CREATE TABLE room_message_hides (
 message_id text NOT NULL REFERENCES institution_room_messages(id) ON DELETE CASCADE,
 user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 PRIMARY KEY(message_id,user_id)
);
CREATE INDEX room_message_hides_user ON room_message_hides(user_id,message_id);
