-- Group photo references: private immutable scanned files, never public object URLs.
CREATE TABLE institution_room_photos (
 message_id text PRIMARY KEY REFERENCES institution_room_messages(id) ON DELETE CASCADE,
 file_id text NOT NULL UNIQUE REFERENCES storage_files(id) ON DELETE RESTRICT
);
