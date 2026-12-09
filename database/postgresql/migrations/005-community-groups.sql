-- Opt-in self-join community groups, separate from restricted institution rooms.
ALTER TABLE institution_rooms ADD COLUMN community_group boolean NOT NULL DEFAULT false;
ALTER TABLE institution_room_members DROP CONSTRAINT institution_room_members_role_check;
ALTER TABLE institution_room_members ADD CONSTRAINT institution_room_members_role_check CHECK (role IN ('student','parent','teacher','lecturer','staff','administrator','member'));
ALTER TABLE institution_room_members ADD COLUMN community_joined bigint;
ALTER TABLE institution_room_members ADD COLUMN community_admin_retired boolean NOT NULL DEFAULT false;
CREATE TABLE community_admin_votes (
 room_id text NOT NULL REFERENCES institution_rooms(id),
 target_id text NOT NULL REFERENCES users(id),
 voter_id text NOT NULL REFERENCES users(id),
 PRIMARY KEY(room_id,target_id,voter_id),
 CHECK(target_id<>voter_id)
);
