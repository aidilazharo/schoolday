CREATE TABLE subgroup_details (
 room_id text PRIMARY KEY REFERENCES institution_rooms(id),
 private boolean NOT NULL DEFAULT false,
 session text NOT NULL DEFAULT '' CHECK(char_length(session)<=40),
 closed boolean NOT NULL DEFAULT false
);
CREATE TABLE subgroup_invites (
 room_id text NOT NULL REFERENCES subgroup_details(room_id),
 user_id text NOT NULL REFERENCES users(id),
 PRIMARY KEY(room_id,user_id)
);
