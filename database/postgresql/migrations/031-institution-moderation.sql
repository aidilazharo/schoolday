-- Private cases for provisioned institution rooms. No grants are implicit.
CREATE TABLE institution_message_reports (
  id uuid PRIMARY KEY,
  message_id text NOT NULL REFERENCES institution_room_messages(id) ON DELETE RESTRICT,
  reporter_id text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reason text NOT NULL CHECK (reason IN ('harassment','safety','spam','other')),
  created bigint NOT NULL CHECK (created>=0),
  UNIQUE (message_id,reporter_id)
);
CREATE INDEX institution_message_reports_created ON institution_message_reports(created,id);
CREATE TABLE institution_moderator_decisions (
  report_id uuid PRIMARY KEY REFERENCES institution_message_reports(id) ON DELETE RESTRICT,
  moderator_id text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  outcome text NOT NULL CHECK (outcome IN ('upheld','dismissed')),
  created bigint NOT NULL CHECK (created>=0)
);
