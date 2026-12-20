-- Local synthetic schema candidate only; intentionally not in the production migration manifest.
-- A pin points to a message already in the authorized room; no copied bodies or learner data.
CREATE TABLE institution_class_notice_pins (
 room_id text PRIMARY KEY REFERENCES institution_rooms(id),
 message_id text REFERENCES institution_room_messages(id) ON DELETE SET NULL
);
